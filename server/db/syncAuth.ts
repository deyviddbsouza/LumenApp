import fs from 'fs';
import { createSupabaseAnonClient } from '../supabaseConfig.ts';
import { type UserProfile, type StoredUserRecord, type LocalDatabaseFile, LOCAL_DB_PATH, UUID_REGEX, toUserMetadataPayload, createEmptyUserData, parseCustomFields } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { supabaseSessionStore } from '../supabaseSessionStore.ts';
import { sanitizeAvatarColor } from '../../src/utils/avatarColors.ts';
import { sanitizeStoredPreferences } from '../../src/utils/preferences.ts';

/** Sync: identidade local↔Auth (rekey, perfil Auth, leitura do store local). */
export function withSyncAuth<TBase extends DbConstructor>(Base: TBase) {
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
            `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, preferences, terms_accepted_at, terms_version, created_at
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
                (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, preferences, terms_accepted_at, terms_version, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, $15, $16, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 email = EXCLUDED.email,
                 password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), public.lumen_users.password_hash),
                 terms_accepted_at = COALESCE(public.lumen_users.terms_accepted_at, EXCLUDED.terms_accepted_at),
                 terms_version = COALESCE(public.lumen_users.terms_version, EXCLUDED.terms_version),
                 updated_at = NOW()`,
              [
                newId,
                r.name,
                r.email,
                r.password_hash,
                sanitizeAvatarColor(r.avatar_color),
                r.phone ?? null,
                r.city ?? null,
                r.occupation ?? null,
                r.birth_date ?? null,
                r.monthly_income_cents ?? null,
                r.bio ?? null,
                JSON.stringify(parseCustomFields(r.custom_fields)),
                JSON.stringify(sanitizeStoredPreferences(r.preferences) ?? {}),
                r.terms_accepted_at ?? null,
                r.terms_version ?? null,
                r.created_at ?? new Date().toISOString(),
              ]
            );
            await client.query(`UPDATE public.lumen_accounts SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_credit_cards SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_transactions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_subscriptions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_budgets SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_goals SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
            await client.query(`UPDATE public.lumen_goal_contributions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]).catch(() => {});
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
  };
}
