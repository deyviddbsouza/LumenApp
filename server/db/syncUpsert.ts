import { toPublicProfile, createEmptyUserData } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { sanitizeAvatarColor } from '../../src/utils/avatarColors.ts';
import { sanitizeStoredPreferences } from '../../src/utils/preferences.ts';

/** Sync: upsert em massa dos registros locais no Supabase. */
export function withSyncUpsert<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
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
                (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, preferences, terms_accepted_at, terms_version, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16, NOW())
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
                 preferences = CASE
                   WHEN EXCLUDED.preferences <> '{}'::jsonb THEN EXCLUDED.preferences
                   ELSE public.lumen_users.preferences
                 END,
                 terms_accepted_at = COALESCE(public.lumen_users.terms_accepted_at, EXCLUDED.terms_accepted_at),
                 terms_version = COALESCE(public.lumen_users.terms_version, EXCLUDED.terms_version),
                 updated_at = NOW()`,
              [
                u.id,
                u.name,
                u.email.toLowerCase(),
                u.passwordHash,
                sanitizeAvatarColor(u.avatarColor),
                u.phone ?? null,
                u.city ?? null,
                u.occupation ?? null,
                u.birthDate ?? null,
                u.monthlyIncomeCents ?? null,
                u.bio ?? null,
                JSON.stringify(u.customFields ?? []),
                JSON.stringify(sanitizeStoredPreferences(u.preferences) ?? {}),
                u.termsAcceptedAt ?? null,
                u.termsVersion ?? null,
                u.createdAt,
              ]
            );
            syncedRecords += 1;

            for (const acc of d.accounts) {
              await client.query(
                `INSERT INTO public.lumen_accounts (id, user_id, name, institution, kind, initial_balance_cents, yield_label, deleted_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   institution = EXCLUDED.institution,
                   kind = EXCLUDED.kind,
                   initial_balance_cents = EXCLUDED.initial_balance_cents,
                   yield_label = EXCLUDED.yield_label,
                   deleted_at = EXCLUDED.deleted_at,
                   updated_at = NOW()`,
                [
                  acc.id,
                  uid,
                  acc.name,
                  acc.institution,
                  acc.kind,
                  acc.initialBalanceCents,
                  acc.yieldLabel ?? null,
                  acc.deletedAt ?? null,
                ]
              );
              syncedRecords += 1;
            }

            for (const card of d.cards) {
              await client.query(
                `INSERT INTO public.lumen_credit_cards (id, user_id, name, issuer, last_four, limit_cents, closing_day, due_day, network, deleted_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   issuer = EXCLUDED.issuer,
                   last_four = EXCLUDED.last_four,
                   limit_cents = EXCLUDED.limit_cents,
                   closing_day = EXCLUDED.closing_day,
                   due_day = EXCLUDED.due_day,
                   network = EXCLUDED.network,
                   deleted_at = EXCLUDED.deleted_at,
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
                  card.deletedAt ?? null,
                ]
              );
              syncedRecords += 1;
            }

            for (const tx of d.transactions) {
              await client.query(
                `INSERT INTO public.lumen_transactions
                  (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, notes, external_id, deleted_at, recurrence_source_id, recurrence_occurrence_date, split_group_id, reconciled_at, is_balance_adjustment, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, NOW())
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
                   installment_group_id = EXCLUDED.installment_group_id,
                   recurrence_source_id = EXCLUDED.recurrence_source_id,
                   recurrence_occurrence_date = EXCLUDED.recurrence_occurrence_date,
                   split_group_id = EXCLUDED.split_group_id,
                   reconciled_at = EXCLUDED.reconciled_at,
                   is_balance_adjustment = EXCLUDED.is_balance_adjustment,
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
                  tx.installmentGroupId ?? null,
                  tx.notes ?? null,
                  tx.externalId ??
                    tx.notes?.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255) ??
                    null,
                  tx.deletedAt ?? null,
                  tx.recurrenceSourceId ?? null,
                  tx.recurrenceOccurrenceDate ?? null,
                  tx.splitGroupId ?? null,
                  tx.reconciledAt ?? null,
                  Boolean(tx.isBalanceAdjustment),
                ]
              );
              syncedRecords += 1;
            }

            for (const sub of d.subscriptions) {
              await client.query(
                `INSERT INTO public.lumen_subscriptions
                  (id, user_id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status, billing_day, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   name = EXCLUDED.name,
                   category = EXCLUDED.category,
                   amount_cents = EXCLUDED.amount_cents,
                   billing_cycle = EXCLUDED.billing_cycle,
                   next_billing_date = EXCLUDED.next_billing_date,
                   card_id = EXCLUDED.card_id,
                   account_id = EXCLUDED.account_id,
                   status = EXCLUDED.status,
                   billing_day = EXCLUDED.billing_day,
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
                  sub.billingDay ?? null,
                ]
              );
              syncedRecords += 1;
            }

            for (const bud of d.budgets) {
              await client.query(
                `INSERT INTO public.lumen_budgets (id, user_id, category, limit_cents, month, rollover, kind, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   category = EXCLUDED.category,
                   limit_cents = EXCLUDED.limit_cents,
                   month = EXCLUDED.month,
                   rollover = EXCLUDED.rollover,
                   kind = EXCLUDED.kind,
                   updated_at = NOW()`,
                [bud.id, uid, bud.category, bud.limitCents, bud.month ?? null, Boolean(bud.rollover), bud.kind ?? 'category']
              );
              syncedRecords += 1;
            }

            for (const goal of d.goals) {
              await client.query(
                `INSERT INTO public.lumen_goals (id, user_id, title, target_cents, current_cents, monthly_target_cents, target_date, linked_account_id, linked_baseline_cents, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   title = EXCLUDED.title,
                   target_cents = EXCLUDED.target_cents,
                   current_cents = EXCLUDED.current_cents,
                   monthly_target_cents = EXCLUDED.monthly_target_cents,
                   target_date = EXCLUDED.target_date,
                   linked_account_id = EXCLUDED.linked_account_id,
                   linked_baseline_cents = EXCLUDED.linked_baseline_cents,
                   updated_at = NOW()`,
                [
                  goal.id,
                  uid,
                  goal.title,
                  goal.targetCents,
                  goal.currentCents,
                  goal.monthlyTargetCents,
                  goal.targetDate,
                  goal.linkedAccountId ?? null,
                  goal.linkedBaselineCents ?? null,
                ]
              );
              syncedRecords += 1;
            }

            for (const contribution of d.goalContributions ?? []) {
              await client.query(
                `INSERT INTO public.lumen_goal_contributions (id, user_id, goal_id, amount_cents, date, account_id, transaction_id, record_only, reversed_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
                 ON CONFLICT (id) DO UPDATE SET
                   goal_id = EXCLUDED.goal_id,
                   amount_cents = EXCLUDED.amount_cents,
                   date = EXCLUDED.date,
                   account_id = EXCLUDED.account_id,
                   transaction_id = EXCLUDED.transaction_id,
                   record_only = EXCLUDED.record_only,
                   reversed_at = EXCLUDED.reversed_at,
                   updated_at = NOW()`,
                [
                  contribution.id,
                  uid,
                  contribution.goalId,
                  contribution.amountCents,
                  contribution.date,
                  contribution.accountId ?? null,
                  contribution.transactionId ?? null,
                  contribution.recordOnly,
                  contribution.reversedAt ?? null,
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
  };
}
