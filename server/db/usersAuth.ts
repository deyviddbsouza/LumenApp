import crypto from 'crypto';
import type { ProfileCustomField } from '../../src/types/lumen.ts';
import { type UserProfile, type StoredUserRecord, throwIfRestError, AVATAR_COLORS, mapRowToProfile, toPublicProfile, createEmptyUserData, parseCustomFields } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Usuários: busca e criação (autenticação). */
export function withUsersAuth<TBase extends DbConstructor>(Base: TBase) {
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

    /**
     * Usuário + versão de sessão numa ÚNICA consulta: é o caminho quente
     * do requireAuth (toda requisição autenticada). Sem cache — a
     * revogação por session_version vale na requisição seguinte, em
     * qualquer instância. Erro de banco PROPAGA (fail-closed): nunca
     * devolver uma versão velha em silêncio.
     */
    async findUserSessionState(
      userId: string
    ): Promise<{ user: UserProfile; sessionVersion: number } | null> {
      const memoryVersion = this.sessionVersions.get(userId) ?? 0;
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `SELECT id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at, session_version
           FROM public.lumen_users WHERE id = $1 LIMIT 1`,
          [userId]
        );
        if (res.rows.length === 0) return null;
        const r = res.rows[0];
        return {
          user: mapRowToProfile(r),
          sessionVersion: Math.max(
            memoryVersion,
            Number(r.session_version ?? 0)
          ),
        };
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .select(
            'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at, session_version'
          )
          .eq('id', userId)
          .limit(1);
        throwIfRestError(error, 'Erro ao validar sessão');
        if (!data || data.length === 0) return null;
        const r = data[0] as Record<string, unknown>;
        return {
          user: mapRowToProfile(r),
          sessionVersion: Math.max(
            memoryVersion,
            Number(r.session_version ?? 0)
          ),
        };
      }

      const db = this.loadLocal();
      const u = db.users[userId];
      if (!u) return null;
      return {
        user: toPublicProfile(u),
        sessionVersion: Math.max(memoryVersion, u.sessionVersion ?? 0),
      };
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
  };
}
