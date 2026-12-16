import fs from 'fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureSupabaseSchema } from '../schema.ts';
import { createSupabaseAnonClient } from '../supabaseConfig.ts';
import { type UserProfile, type UserFinancialData, type SyncResult, type StoredUserRecord, throwIfRestError, type LocalDatabaseFile, LOCAL_DB_PATH, UUID_REGEX, toPublicProfile, toUserMetadataPayload, createEmptyUserData, parseCustomFields } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { supabaseSessionStore } from '../supabaseSessionStore.ts';

/** Bootstrap/schema, sincronização local↔Supabase e perfil Auth. */
export function withSync<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    async rekeyLocalUserId(oldId: string, newId: string): Promise<UserProfile | null> {
      if (!oldId || !newId || oldId === newId) {
        return this.findUserById(newId || oldId);
      }

      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const res = await client.query(
            `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at
             FROM public.lumen_users WHERE id = $1 LIMIT 1`,
            [oldId]
          );
          if (res.rows.length > 0) {
            const r = res.rows[0];
            const tempEmail = `migrating-${oldId.replace(/[^a-zA-Z0-9_-]/g, '')}@lumen.invalid`;
            await client.query(
              `UPDATE public.lumen_users SET email = $1 WHERE id = $2`,
              [tempEmail, oldId]
            );
            await client.query(
              `INSERT INTO public.lumen_users
                (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 email = EXCLUDED.email,
                 password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), public.lumen_users.password_hash),
                 updated_at = NOW()`,
              [
                newId,
                r.name,
                r.email,
                r.password_hash,
                r.avatar_color ?? '#0F172A',
                r.phone ?? null,
                r.city ?? null,
                r.occupation ?? null,
                r.birth_date ?? null,
                r.monthly_income_cents ?? null,
                r.bio ?? null,
                JSON.stringify(parseCustomFields(r.custom_fields)),
                r.created_at ?? new Date().toISOString(),
              ]
            );
            await client.query(`UPDATE public.lumen_accounts SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_credit_cards SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_transactions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_subscriptions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_budgets SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_goals SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`DELETE FROM public.lumen_users WHERE id = $1`, [oldId]);
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }

      const db = this.loadLocal();
      const existing = db.users[oldId];
      if (existing) {
        const migratedUser: StoredUserRecord = {
          ...existing,
          id: newId,
          updatedAt: new Date().toISOString(),
        };
        db.users[newId] = migratedUser;
        delete db.users[oldId];

        const existingData = db.dataByUser[oldId] ?? createEmptyUserData();
        db.dataByUser[newId] = existingData;
        delete db.dataByUser[oldId];
        this.saveLocal();
      }

      await supabaseSessionStore.rekey(oldId, newId);

      return this.findUserById(newId);
    }

    async syncAuthProfileForUser(
      profile: UserProfile,
      plainPassword?: string
    ): Promise<boolean> {
      if (this.supabaseAdmin && UUID_REGEX.test(profile.id)) {
        try {
          const { error } = await this.supabaseAdmin.auth.admin.updateUserById(
            profile.id,
            {
              email: profile.email,
              ...(plainPassword ? { password: plainPassword } : {}),
              user_metadata: toUserMetadataPayload(profile),
            }
          );
          if (!error) return true;
        } catch {
          // fallback below
        }
      }

      const sess = await this.getUserSupabaseSession(profile.id);
      if (sess) {
        const anon = createSupabaseAnonClient();
        if (anon) {
          try {
            const { error: sessErr } = await anon.auth.setSession({
              access_token: sess.accessToken,
              refresh_token: sess.refreshToken || sess.accessToken,
            });
            if (!sessErr) {
              const { data, error } = await anon.auth.updateUser({
                ...(plainPassword ? { password: plainPassword } : {}),
                data: toUserMetadataPayload(profile),
              });
              if (!error && data.user) {
                return true;
              }
            }
          } catch {
            // ignore quietly
          }
        }
      }

      return false;
    }

    async deleteAuthAdminUser(userId: string): Promise<void> {
      if (!this.supabaseAdmin || !UUID_REGEX.test(userId)) return;
      try {
        await this.supabaseAdmin.auth.admin.deleteUser(userId);
      } catch {
        // ignore if user was not created in Supabase Auth
      }
    }

    readLocalFileIfExists(): LocalDatabaseFile | null {
      try {
        if (!fs.existsSync(LOCAL_DB_PATH)) return null;
        const raw = fs.readFileSync(LOCAL_DB_PATH, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalDatabaseFile>;
        return {
          users: parsed.users ?? {},
          dataByUser: parsed.dataByUser ?? {},
        };
      } catch {
        return null;
      }
    }

    async syncUserViaRestClient(
      client: SupabaseClient,
      user: UserProfile,
      data: UserFinancialData,
      passwordHash?: string
    ): Promise<number> {
      const nowIso = new Date().toISOString();
      let synced = 0;

      const { error: userErr } = await client.from('lumen_users').upsert({
        id: user.id,
        name: user.name,
        email: user.email.toLowerCase(),
        ...(passwordHash ? { password_hash: passwordHash } : {}),
        avatar_color: user.avatarColor || '#0F172A',
        phone: user.phone ?? null,
        city: user.city ?? null,
        occupation: user.occupation ?? null,
        birth_date: user.birthDate ?? null,
        monthly_income_cents: user.monthlyIncomeCents ?? null,
        bio: user.bio ?? null,
        custom_fields: user.customFields ?? [],
        created_at: user.createdAt,
        updated_at: nowIso,
      });
      if (userErr) {
        return 0;
      }
      synced += 1;

      if (data.accounts.length > 0) {
        const { error: syncErr_lumen_accounts } = await client.from('lumen_accounts').upsert(
          data.accounts.map((a) => ({
            id: a.id,
            user_id: user.id,
            name: a.name,
            institution: a.institution,
            kind: a.kind,
            initial_balance_cents: a.initialBalanceCents,
            yield_label: a.yieldLabel ?? null,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_accounts, 'Erro ao sincronizar lumen_accounts');
        synced += data.accounts.length;
      }
      if (data.cards.length > 0) {
        const { error: syncErr_lumen_credit_cards } = await client.from('lumen_credit_cards').upsert(
          data.cards.map((c) => ({
            id: c.id,
            user_id: user.id,
            name: c.name,
            issuer: c.issuer,
            last_four: c.lastFour,
            limit_cents: c.limitCents,
            closing_day: c.closingDay,
            due_day: c.dueDay,
            network: c.network,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_credit_cards, 'Erro ao sincronizar lumen_credit_cards');
        synced += data.cards.length;
      }
      if (data.transactions.length > 0) {
        const { error: syncErr_lumen_transactions } = await client.from('lumen_transactions').upsert(
          data.transactions.map((t) => ({
            id: t.id,
            user_id: user.id,
            title: t.title,
            amount_cents: t.amountCents,
            type: t.type,
            category: t.category,
            account_id: t.accountId,
            target_account_id: t.targetAccountId ?? null,
            card_id: t.cardId ?? null,
            date: t.date,
            status: t.status,
            is_recurring: Boolean(t.isRecurring),
            installment_current: t.installmentCurrent ?? null,
            installment_total: t.installmentTotal ?? null,
            notes: t.notes ?? null,
            external_id:
              t.externalId ??
              t.notes?.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255) ??
              null,
            // Propaga o soft delete: sem isto o sync ressuscitaria o
            // lançamento excluído no Supabase.
            deleted_at: t.deletedAt ?? null,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_transactions, 'Erro ao sincronizar lumen_transactions');
        synced += data.transactions.length;
      }
      if (data.subscriptions.length > 0) {
        const { error: syncErr_lumen_subscriptions } = await client.from('lumen_subscriptions').upsert(
          data.subscriptions.map((s) => ({
            id: s.id,
            user_id: user.id,
            name: s.name,
            category: s.category,
            amount_cents: s.amountCents,
            billing_cycle: s.billingCycle,
            next_billing_date: s.nextBillingDate,
            card_id: s.cardId ?? null,
            account_id: s.accountId ?? null,
            status: s.status,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_subscriptions, 'Erro ao sincronizar lumen_subscriptions');
        synced += data.subscriptions.length;
      }
      if (data.budgets.length > 0) {
        const { error: syncErr_lumen_budgets } = await client.from('lumen_budgets').upsert(
          data.budgets.map((b) => ({
            id: b.id,
            user_id: user.id,
            category: b.category,
            limit_cents: b.limitCents,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_budgets, 'Erro ao sincronizar lumen_budgets');
        synced += data.budgets.length;
      }
      if ((data.categories ?? []).length > 0) {
        const { error: syncErr_lumen_categories } = await client
          .from('lumen_categories')
          .upsert(
            data.categories.map((c) => ({
              id: c.id,
              user_id: user.id,
              name: c.name,
              kind: c.kind,
              icon: c.icon,
              updated_at: nowIso,
            }))
          );
        throwIfRestError(
          syncErr_lumen_categories,
          'Erro ao sincronizar lumen_categories'
        );
        synced += data.categories.length;
      }
      if (data.goals.length > 0) {
        const { error: syncErr_lumen_goals } = await client.from('lumen_goals').upsert(
          data.goals.map((g) => ({
            id: g.id,
            user_id: user.id,
            title: g.title,
            target_cents: g.targetCents,
            current_cents: g.currentCents,
            monthly_target_cents: g.monthlyTargetCents,
            target_date: g.targetDate,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_goals, 'Erro ao sincronizar lumen_goals');
        synced += data.goals.length;
      }

      return synced;
    }

    async upsertLocalRecordsIntoSupabase(userIds?: string[]): Promise<number> {
      const local = this.readLocalFileIfExists();
      if (!local) return 0;

      const targetIds = userIds ?? Object.keys(local.users);
      let syncedRecords = 0;

      for (const uid of targetIds) {
        const u = local.users[uid];
        if (!u) continue;
        const d = local.dataByUser[uid] ?? createEmptyUserData();

        if (this.isPostgresActive() && this.pool) {
          const client = await this.pool.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              `INSERT INTO public.lumen_users
                (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 email = EXCLUDED.email,
                 avatar_color = EXCLUDED.avatar_color,
                 phone = COALESCE(EXCLUDED.phone, public.lumen_users.phone),
                 city = COALESCE(EXCLUDED.city, public.lumen_users.city),
                 occupation = COALESCE(EXCLUDED.occupation, public.lumen_users.occupation),
                 birth_date = COALESCE(EXCLUDED.birth_date, public.lumen_users.birth_date),
                 monthly_income_cents = COALESCE(EXCLUDED.monthly_income_cents, public.lumen_users.monthly_income_cents),
                 bio = COALESCE(EXCLUDED.bio, public.lumen_users.bio),
                 custom_fields = CASE
                   WHEN jsonb_array_length(EXCLUDED.custom_fields) > 0 THEN EXCLUDED.custom_fields
                   ELSE public.lumen_users.custom_fields
                 END,
                 updated_at = NOW()`,
              [
                u.id,
                u.name,
                u.email.toLowerCase(),
                u.passwordHash,
                u.avatarColor || '#0F172A',
                u.phone ?? null,
                u.city ?? null,
                u.occupation ?? null,
                u.birthDate ?? null,
                u.monthlyIncomeCents ?? null,
                u.bio ?? null,
                JSON.stringify(u.customFields ?? []),
                u.createdAt,
              ]
            );
            syncedRecords += 1;

            for (const acc of d.accounts) {
              await client.query(
                `INSERT INTO public.lumen_accounts (id, user_id, name, institution, kind, initial_balance_cents, yield_label, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   institution = EXCLUDED.institution,
                   kind = EXCLUDED.kind,
                   initial_balance_cents = EXCLUDED.initial_balance_cents,
                   yield_label = EXCLUDED.yield_label,
                   updated_at = NOW()`,
                [
                  acc.id,
                  uid,
                  acc.name,
                  acc.institution,
                  acc.kind,
                  acc.initialBalanceCents,
                  acc.yieldLabel ?? null,
                ]
              );
              syncedRecords += 1;
            }

            for (const card of d.cards) {
              await client.query(
                `INSERT INTO public.lumen_credit_cards (id, user_id, name, issuer, last_four, limit_cents, closing_day, due_day, network, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   issuer = EXCLUDED.issuer,
                   last_four = EXCLUDED.last_four,
                   limit_cents = EXCLUDED.limit_cents,
                   closing_day = EXCLUDED.closing_day,
                   due_day = EXCLUDED.due_day,
                   network = EXCLUDED.network,
                   updated_at = NOW()`,
                [
                  card.id,
                  uid,
                  card.name,
                  card.issuer,
                  card.lastFour,
                  card.limitCents,
                  card.closingDay,
                  card.dueDay,
                  card.network,
                ]
              );
              syncedRecords += 1;
            }

            for (const tx of d.transactions) {
              await client.query(
                `INSERT INTO public.lumen_transactions
                  (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, external_id, deleted_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   title = EXCLUDED.title,
                   amount_cents = EXCLUDED.amount_cents,
                   type = EXCLUDED.type,
                   category = EXCLUDED.category,
                   account_id = EXCLUDED.account_id,
                   target_account_id = EXCLUDED.target_account_id,
                   card_id = EXCLUDED.card_id,
                   date = EXCLUDED.date,
                   status = EXCLUDED.status,
                   is_recurring = EXCLUDED.is_recurring,
                   installment_current = EXCLUDED.installment_current,
                   installment_total = EXCLUDED.installment_total,
                   notes = EXCLUDED.notes,
                   external_id = EXCLUDED.external_id,
                   deleted_at = EXCLUDED.deleted_at,
                   updated_at = NOW()`,
                [
                  tx.id,
                  uid,
                  tx.title,
                  tx.amountCents,
                  tx.type,
                  tx.category,
                  tx.accountId,
                  tx.targetAccountId ?? null,
                  tx.cardId ?? null,
                  tx.date,
                  tx.status,
                  Boolean(tx.isRecurring),
                  tx.installmentCurrent ?? null,
                  tx.installmentTotal ?? null,
                  tx.notes ?? null,
                  tx.externalId ??
                    tx.notes?.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255) ??
                    null,
                  tx.deletedAt ?? null,
                ]
              );
              syncedRecords += 1;
            }

            for (const sub of d.subscriptions) {
              await client.query(
                `INSERT INTO public.lumen_subscriptions
                  (id, user_id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   category = EXCLUDED.category,
                   amount_cents = EXCLUDED.amount_cents,
                   billing_cycle = EXCLUDED.billing_cycle,
                   next_billing_date = EXCLUDED.next_billing_date,
                   card_id = EXCLUDED.card_id,
                   account_id = EXCLUDED.account_id,
                   status = EXCLUDED.status,
                   updated_at = NOW()`,
                [
                  sub.id,
                  uid,
                  sub.name,
                  sub.category,
                  sub.amountCents,
                  sub.billingCycle,
                  sub.nextBillingDate,
                  sub.cardId ?? null,
                  sub.accountId ?? null,
                  sub.status,
                ]
              );
              syncedRecords += 1;
            }

            for (const bud of d.budgets) {
              await client.query(
                `INSERT INTO public.lumen_budgets (id, user_id, category, limit_cents, updated_at)
                 VALUES ($1, $2, $3, $4, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   category = EXCLUDED.category,
                   limit_cents = EXCLUDED.limit_cents,
                   updated_at = NOW()`,
                [bud.id, uid, bud.category, bud.limitCents]
              );
              syncedRecords += 1;
            }

            for (const goal of d.goals) {
              await client.query(
                `INSERT INTO public.lumen_goals (id, user_id, title, target_cents, current_cents, monthly_target_cents, target_date, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   title = EXCLUDED.title,
                   target_cents = EXCLUDED.target_cents,
                   current_cents = EXCLUDED.current_cents,
                   monthly_target_cents = EXCLUDED.monthly_target_cents,
                   target_date = EXCLUDED.target_date,
                   updated_at = NOW()`,
                [
                  goal.id,
                  uid,
                  goal.title,
                  goal.targetCents,
                  goal.currentCents,
                  goal.monthlyTargetCents,
                  goal.targetDate,
                ]
              );
              syncedRecords += 1;
            }

            for (const cat of d.categories ?? []) {
              await client.query(
                `INSERT INTO public.lumen_categories (id, user_id, name, kind, icon, updated_at)
                 VALUES ($1, $2, $3, $4, $5, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   kind = EXCLUDED.kind,
                   icon = EXCLUDED.icon,
                   updated_at = NOW()`,
                [cat.id, uid, cat.name, cat.kind, cat.icon]
              );
              syncedRecords += 1;
            }

            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
        } else if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          syncedRecords += await this.syncUserViaRestClient(
            this.supabaseAdmin,
            toPublicProfile(u),
            d,
            u.passwordHash
          );
        } else {
          const rlsClient = await this.getUserRlsClient(uid);
          if (rlsClient) {
            syncedRecords += await this.syncUserViaRestClient(
              rlsClient,
              toPublicProfile(u),
              d
            );
          }
        }

        await this.syncAuthProfileForUser(toPublicProfile(u));
      }

      return syncedRecords;
    }

    async migrateLocalStoreToSupabase(): Promise<number> {
      if (!this.isSupabaseActive()) return 0;
      return this.upsertLocalRecordsIntoSupabase();
    }

    async syncUserWithRlsIfAvailable(userId: string): Promise<number> {
      if (this.isPostgresActive()) return 0;
      const rlsClient = await this.getUserRlsClient(userId);
      if (!rlsClient) return 0;
      const user = await this.findUserById(userId);
      if (!user) return 0;
      // Raw (inclui soft-deleted) para o sync propagar deleted_at em vez
      // de deixar a cópia do Supabase visível de novo.
      const data = this.getLocalData(userId);
      return this.syncUserViaRestClient(rlsClient, user, data);
    }

    async syncSchema(userId?: string): Promise<SyncResult> {
      if (!this.isSupabaseActive()) {
        await this.init();
      }

      if (this.pool) {
        await ensureSupabaseSchema(this.pool);
        this.pgReady = true;
      }

      const tablesReady = await this.checkSupabaseTablesReady(userId);
      let syncedRecords = 0;
      let supabaseAuthSynced = false;

      if (this.isSupabaseActive() || tablesReady) {
        syncedRecords = await this.upsertLocalRecordsIntoSupabase(
          userId ? [userId] : undefined
        );
      }

      if (userId) {
        const user = await this.findUserById(userId);
        if (user) {
          if (tablesReady && !this.isSupabaseActive()) {
            const rlsSynced = await this.syncUserWithRlsIfAvailable(userId);
            syncedRecords = Math.max(syncedRecords, rlsSynced);
          }
          if (this.isSupabaseActive()) {
            const data = await this.getUserData(userId);
            syncedRecords = Math.max(
              syncedRecords,
              1 +
                data.accounts.length +
                data.cards.length +
                data.transactions.length +
                data.subscriptions.length +
                data.budgets.length +
                data.goals.length +
                (data.categories?.length ?? 0)
            );
          }
          supabaseAuthSynced =
            UUID_REGEX.test(user.id) &&
            ((await this.syncAuthProfileForUser(user)) ||
              this.hasUserSupabaseSession(user.id) ||
              this.isSupabaseAuthConfigured());
        }
      }

      return {
        provider: this.getProvider(),
        synced: true,
        supabaseAuthConfigured: this.isSupabaseAuthConfigured(),
        supabaseAuthSynced,
        tablesReady,
        tablesCount: 8,
        syncedRecords,
        projectHost: this.getProjectHost(),
        syncedAt: new Date().toISOString(),
      };
    }
  };
}
