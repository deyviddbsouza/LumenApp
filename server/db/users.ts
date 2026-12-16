import crypto from 'crypto';
import { logNotice } from '../logError.ts';
import type { ProfileCustomField } from '../../src/types/lumen.ts';
import { type UserProfile, type UserProfilePatch, type StoredUserRecord, DbHttpError, throwIfRestError, AVATAR_COLORS, mapRowToProfile, toPublicProfile, createEmptyUserData, parseCustomFields } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de usuários, perfil, senha e versão de sessão. */
export function withUsers<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- USERS ---------------- */
    async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
      const normalized = email.trim().toLowerCase();
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at
           FROM public.lumen_users WHERE LOWER(BTRIM(email)) = $1 LIMIT 1`,
          [normalized]
        );
        if (res.rows.length === 0) return null;
        const r = res.rows[0];
        return {
          ...mapRowToProfile(r),
          passwordHash: String(r.password_hash ?? ''),
        };
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .select(
            'id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
          )
          .eq('email', normalized)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar usuário por e-mail');
        if (data && data.length > 0) {
          const r = data[0] as Record<string, unknown>;
          return {
            ...mapRowToProfile(r),
            passwordHash: String(r.password_hash ?? ''),
          };
        }
        return null;
      }

      const db = this.loadLocal();
      const match = Object.values(db.users).find(
        (u) => u.email.toLowerCase() === normalized
      );
      return match
        ? {
            ...match,
            customFields: Array.isArray(match.customFields) ? match.customFields : [],
          }
        : null;
    }

    async findUserById(userId: string): Promise<UserProfile | null> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `SELECT id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at
           FROM public.lumen_users WHERE id = $1 LIMIT 1`,
          [userId]
        );
        if (res.rows.length === 0) return null;
        return mapRowToProfile(res.rows[0]);
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .select(
            'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
          )
          .eq('id', userId)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar usuário');
        if (data && data.length > 0) {
          return mapRowToProfile(data[0] as Record<string, unknown>);
        }
        return null;
      }

      const db = this.loadLocal();
      const u = db.users[userId];
      if (!u) return null;
      return toPublicProfile(u);
    }

    async findUserWithHashById(userId: string): Promise<StoredUserRecord | null> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at
           FROM public.lumen_users WHERE id = $1 LIMIT 1`,
          [userId]
        );
        if (res.rows.length === 0) return null;
        const r = res.rows[0];
        return {
          ...mapRowToProfile(r),
          passwordHash: String(r.password_hash ?? ''),
        };
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .select(
            'id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
          )
          .eq('id', userId)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar usuário');
        if (data && data.length > 0) {
          const r = data[0] as Record<string, unknown>;
          return {
            ...mapRowToProfile(r),
            passwordHash: String(r.password_hash ?? ''),
          };
        }
        return null;
      }

      const db = this.loadLocal();
      const u = db.users[userId];
      return u
        ? { ...u, customFields: Array.isArray(u.customFields) ? u.customFields : [] }
        : null;
    }

    async createUser(input: {
      id?: string;
      name: string;
      email: string;
      passwordHash: string;
      phone?: string;
      city?: string;
      occupation?: string;
      birthDate?: string;
      monthlyIncomeCents?: number | null;
      bio?: string;
      customFields?: ProfileCustomField[];
      avatarColor?: string;
    }): Promise<UserProfile> {
      const id = input.id ?? `usr_${crypto.randomUUID()}`;
      const normalizedEmail = input.email.trim().toLowerCase();
      const avatarColor =
        input.avatarColor ||
        AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)] ||
        '#0F172A';
      const nowIso = new Date().toISOString();
      const customFields = parseCustomFields(input.customFields ?? []);

      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `INSERT INTO public.lumen_users
            (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             email = EXCLUDED.email,
             password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), public.lumen_users.password_hash),
             updated_at = NOW()
           RETURNING id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at`,
          [
            id,
            input.name.trim(),
            normalizedEmail,
            input.passwordHash,
            avatarColor,
            input.phone ?? null,
            input.city ?? null,
            input.occupation ?? null,
            input.birthDate ?? null,
            input.monthlyIncomeCents ?? null,
            input.bio ?? null,
            JSON.stringify(customFields),
          ]
        );
        const profile = mapRowToProfile(res.rows[0]);
        await this.syncAuthProfileForUser(profile);
        return profile;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .upsert({
            id,
            name: input.name.trim(),
            email: normalizedEmail,
            password_hash: input.passwordHash,
            avatar_color: avatarColor,
            phone: input.phone ?? null,
            city: input.city ?? null,
            occupation: input.occupation ?? null,
            birth_date: input.birthDate ?? null,
            monthly_income_cents: input.monthlyIncomeCents ?? null,
            bio: input.bio ?? null,
            custom_fields: customFields,
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select(
            'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
          )
          .single();
        if (error || !data) {
          throw new Error(error?.message || 'Erro ao criar usuário no Supabase.');
        }
        const profile = mapRowToProfile(data as Record<string, unknown>);
        await this.syncAuthProfileForUser(profile);
        return profile;
      }

      const db = this.loadLocal();
      const record: StoredUserRecord = {
        id,
        name: input.name.trim(),
        email: normalizedEmail,
        passwordHash: input.passwordHash,
        avatarColor,
        phone: input.phone,
        city: input.city,
        occupation: input.occupation,
        birthDate: input.birthDate,
        monthlyIncomeCents: input.monthlyIncomeCents ?? null,
        bio: input.bio,
        customFields,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.users[id] = record;
      db.dataByUser[id] = createEmptyUserData();
      this.saveLocal();
      const pub = toPublicProfile(record);
      await this.syncUserWithRlsIfAvailable(id).catch(() => {});
      return pub;
    }

    async updateUserProfile(
      userId: string,
      patch: UserProfilePatch
    ): Promise<UserProfile | null> {
      const existing = await this.findUserById(userId);
      if (!existing) return null;

      const nextName =
        patch.name !== undefined && patch.name.trim()
          ? patch.name.trim()
          : existing.name;
      const nextEmail =
        patch.email !== undefined && patch.email.trim()
          ? patch.email.trim().toLowerCase()
          : existing.email;
      const nextColor =
        patch.avatarColor !== undefined && patch.avatarColor.trim()
          ? patch.avatarColor.trim()
          : existing.avatarColor;
      const nextPhone =
        patch.phone === undefined
          ? existing.phone ?? null
          : patch.phone && patch.phone.trim()
          ? patch.phone.trim()
          : null;
      const nextCity =
        patch.city === undefined
          ? existing.city ?? null
          : patch.city && patch.city.trim()
          ? patch.city.trim()
          : null;
      const nextOccupation =
        patch.occupation === undefined
          ? existing.occupation ?? null
          : patch.occupation && patch.occupation.trim()
          ? patch.occupation.trim()
          : null;
      const nextBirthDate =
        patch.birthDate === undefined
          ? existing.birthDate ?? null
          : patch.birthDate && patch.birthDate.trim()
          ? patch.birthDate.trim()
          : null;
      const nextIncome =
        patch.monthlyIncomeCents === undefined
          ? existing.monthlyIncomeCents ?? null
          : patch.monthlyIncomeCents;
      const nextBio =
        patch.bio === undefined
          ? existing.bio ?? null
          : patch.bio && patch.bio.trim()
          ? patch.bio.trim()
          : null;
      const nextCustomFields =
        patch.customFields !== undefined
          ? parseCustomFields(patch.customFields)
          : existing.customFields;

      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_users
           SET name = $1,
               email = $2,
               avatar_color = $3,
               phone = $4,
               city = $5,
               occupation = $6,
               birth_date = $7,
               monthly_income_cents = $8,
               bio = $9,
               custom_fields = $10::jsonb,
               updated_at = NOW()
           WHERE id = $11
           RETURNING id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at`,
          [
            nextName,
            nextEmail,
            nextColor,
            nextPhone,
            nextCity,
            nextOccupation,
            nextBirthDate,
            nextIncome,
            nextBio,
            JSON.stringify(nextCustomFields),
            userId,
          ]
        );
        if (res.rows.length === 0) return null;
        const updated = mapRowToProfile(res.rows[0]);
        await this.syncAuthProfileForUser(updated);
        return updated;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const nowIso = new Date().toISOString();
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .update({
            name: nextName,
            email: nextEmail,
            avatar_color: nextColor,
            phone: nextPhone,
            city: nextCity,
            occupation: nextOccupation,
            birth_date: nextBirthDate,
            monthly_income_cents: nextIncome,
            bio: nextBio,
            custom_fields: nextCustomFields,
            updated_at: nowIso,
          })
          .eq('id', userId)
          .select(
            'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
          )
          .maybeSingle();
        throwIfRestError(error, 'Erro ao atualizar perfil');
        if (!data) return null;
        const updated = mapRowToProfile(data as Record<string, unknown>);
        await this.syncAuthProfileForUser(updated);
        return updated;
      }

      const db = this.loadLocal();
      const u = db.users[userId];
      if (!u) return null;
      const emailOwner = Object.values(db.users).find(
        (other) => other.id !== userId && other.email.toLowerCase() === nextEmail
      );
      if (emailOwner) {
        throw new DbHttpError(409, 'Este e-mail já está em uso por outra conta.', '23505');
      }
      u.name = nextName;
      u.email = nextEmail;
      u.avatarColor = nextColor;
      u.phone = nextPhone ?? undefined;
      u.city = nextCity ?? undefined;
      u.occupation = nextOccupation ?? undefined;
      u.birthDate = nextBirthDate ?? undefined;
      u.monthlyIncomeCents = nextIncome;
      u.bio = nextBio ?? undefined;
      u.customFields = nextCustomFields;
      u.updatedAt = new Date().toISOString();
      this.saveLocal();
      const pub = toPublicProfile(u);
      await this.syncAuthProfileForUser(pub);
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return pub;
    }

    async updateUserPassword(
      userId: string,
      newPasswordHash: string,
      plainPasswordForAuthSync?: string
    ): Promise<boolean> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_users SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
          [newPasswordHash, userId]
        );
        const profile = await this.findUserById(userId);
        if (profile && plainPasswordForAuthSync) {
          await this.syncAuthProfileForUser(profile, plainPasswordForAuthSync);
        }
        return (res.rowCount ?? 0) > 0;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .update({
            password_hash: newPasswordHash,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar senha');
        if (!data || data.length === 0) return false;
        const profile = await this.findUserById(userId);
        if (profile && plainPasswordForAuthSync) {
          await this.syncAuthProfileForUser(profile, plainPasswordForAuthSync);
        }
        return true;
      }

      const db = this.loadLocal();
      const u = db.users[userId];
      if (!u) return false;
      u.passwordHash = newPasswordHash;
      u.updatedAt = new Date().toISOString();
      this.saveLocal();
      if (plainPasswordForAuthSync) {
        await this.syncAuthProfileForUser(toPublicProfile(u), plainPasswordForAuthSync);
      }
      return true;
    }


    /**
     * Versão de sessão do usuário (claim `ver` do token). Incrementar
     * invalida todos os tokens emitidos antes (logout/troca de senha/e-mail).
     * Persistida em lumen_users.session_version quando a coluna existe;
     * fallback em memória por instância se a coluna ainda não foi criada
     * (ex.: modo REST sem bootstrap de schema).
     */
    async getSessionVersion(userId: string): Promise<number> {
      const memoryVersion = this.sessionVersions.get(userId) ?? 0;
      try {
        if (this.isPostgresActive() && this.pool) {
          const res = await this.pool.query(
            `SELECT session_version FROM public.lumen_users WHERE id = $1 LIMIT 1`,
            [userId]
          );
          if (res.rows.length === 0) return memoryVersion;
          return Math.max(memoryVersion, Number(res.rows[0].session_version ?? 0));
        }
        if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_users')
            .select('session_version')
            .eq('id', userId)
            .limit(1);
          if (error || !data || data.length === 0) return memoryVersion;
          return Math.max(
            memoryVersion,
            Number((data[0] as Record<string, unknown>).session_version ?? 0)
          );
        }
      } catch {
        return memoryVersion;
      }
      const db = this.loadLocal();
      return Math.max(memoryVersion, db.users[userId]?.sessionVersion ?? 0);
    }

    async bumpSessionVersion(userId: string): Promise<number> {
      const next = (await this.getSessionVersion(userId)) + 1;
      this.sessionVersions.set(userId, next);
      try {
        if (this.isPostgresActive() && this.pool) {
          await this.pool.query(
            `UPDATE public.lumen_users SET session_version = $1, updated_at = NOW() WHERE id = $2`,
            [next, userId]
          );
        } else if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          await this.supabaseAdmin
            .from('lumen_users')
            .update({ session_version: next, updated_at: new Date().toISOString() })
            .eq('id', userId);
        } else {
          const db = this.loadLocal();
          if (db.users[userId]) {
            db.users[userId].sessionVersion = next;
            this.saveLocal();
          }
        }
      } catch (err) {
        logNotice('[Lumen DB] Session version persist notice:', err);
      }
      return next;
    }

    async deleteUserAccount(userId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(`DELETE FROM public.lumen_transactions WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_subscriptions WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_budgets WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_goals WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_categories WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_credit_cards WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_accounts WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_users WHERE id = $1`, [userId]);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
        await this.deleteAuthAdminUser(userId);
        await this.clearUserSupabaseSession(userId);
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        for (const table of [
          'lumen_transactions',
          'lumen_subscriptions',
          'lumen_budgets',
          'lumen_goals',
          'lumen_categories',
          'lumen_credit_cards',
          'lumen_accounts',
        ]) {
          const { error } = await this.supabaseAdmin
            .from(table)
            .delete()
            .eq('user_id', userId);
          throwIfRestError(error, `Erro ao excluir dados de ${table}`);
        }
        const { error: userDeleteErr } = await this.supabaseAdmin
          .from('lumen_users')
          .delete()
          .eq('id', userId);
        throwIfRestError(userDeleteErr, 'Erro ao excluir usuário');
        await this.deleteAuthAdminUser(userId);
        await this.clearUserSupabaseSession(userId);
        return;
      }

      const db = this.loadLocal();
      delete db.users[userId];
      delete db.dataByUser[userId];
      await this.clearUserSupabaseSession(userId);
      this.saveLocal();
    }
  };
}
