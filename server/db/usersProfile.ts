import { type UserProfile, type UserProfilePatch, DbHttpError, throwIfRestError, mapRowToProfile, toPublicProfile, parseCustomFields } from './shared.ts';
import {
  normalizeAvatarColor,
  sanitizeAvatarColor,
} from '../../src/utils/avatarColors.ts';
import {
  mergePreferences,
  validatePreferencesPatch,
  type UserPreferences,
  type UserPreferencesPatch,
} from '../../src/utils/preferences.ts';
import type { DbConstructor } from './base.ts';

/** Usuários: perfil e exclusão da conta. */
export function withUsersProfile<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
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
      // Defesa em profundidade: mesmo chamador interno não grava cor
      // fora da lista permitida (a rota já rejeita com 400 antes).
      let nextColor = sanitizeAvatarColor(existing.avatarColor);
      if (patch.avatarColor !== undefined) {
        const normalizedColor = normalizeAvatarColor(patch.avatarColor);
        if (!normalizedColor) {
          throw new DbHttpError(
            400,
            'Cor do perfil inválida. Escolha uma das cores disponíveis.'
          );
        }
        nextColor = normalizedColor;
      }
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
           RETURNING id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, preferences, created_at, updated_at`,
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
            'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, preferences, created_at, updated_at'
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

    /**
     * Preferências na conta (tema, lembretes, privacidade): merge do patch
     * parcial sobre o que já está gravado, para um aparelho mudar o
     * tema sem apagar os lembretes escolhidos no outro. Defesa em
     * profundidade: patch inválido é 400 mesmo de chamador interno
     * (a rota já valida antes). Não sincroniza metadados do Auth —
     * a coluna é a fonte única.
     */
    async updateUserPreferences(
      userId: string,
      patch: UserPreferencesPatch
    ): Promise<UserPreferences | null> {
      const check = validatePreferencesPatch(patch);
      if (!check.valid) throw new DbHttpError(400, check.error);
      const existing = await this.findUserById(userId);
      if (!existing) return null;
      const next = mergePreferences(existing.preferences, check.patch);

      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_users
           SET preferences = $1::jsonb, updated_at = NOW()
           WHERE id = $2
           RETURNING preferences`,
          [JSON.stringify(next), userId]
        );
        if (res.rows.length === 0) return null;
        return next;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_users')
          .update({
            preferences: next,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId)
          .select('preferences')
          .maybeSingle();
        throwIfRestError(error, 'Erro ao salvar preferências');
        if (!data) return null;
        return next;
      }

      const db = this.loadLocal();
      const u = db.users[userId];
      if (!u) return null;
      u.preferences = next;
      u.updatedAt = new Date().toISOString();
      this.saveLocal();
      return next;
    }

    async deleteUserAccount(userId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(`DELETE FROM public.lumen_transactions WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_subscriptions WHERE user_id = $1`, [userId]);
          // Tabelas opcionais (migração 014): confere existência
          // antes — DELETE em tabela ausente abortaria a transação
          // inteira mesmo com .catch no cliente. Inclui o backup de
          // orçamentos duplicados: excluir a conta apaga também as
          // cópias guardadas lá, senão sobra dado financeiro órfão.
          for (const table of [
            'lumen_goal_contributions',
            'lumen_budgets_duplicates_backup',
          ]) {
            const exists = await client.query(
              `SELECT to_regclass($1) AS reg`,
              [`public.${table}`]
            );
            if (exists.rows[0]?.reg) {
              await client.query(
                `DELETE FROM public.${table} WHERE user_id = $1`,
                [userId]
              );
            }
          }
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
          'lumen_goal_contributions',
          // Backup da migração 014 também é dado do usuário:
          // excluir a conta não pode deixar cópia órfã para trás.
          'lumen_budgets_duplicates_backup',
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
          // Tabelas da migração 014 podem não existir ainda.
          if (
            (table === 'lumen_goal_contributions' ||
              table === 'lumen_budgets_duplicates_backup') &&
            error &&
            (error.code === 'PGRST205' || error.code === '42P01')
          ) {
            continue;
          }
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

      // Local não tem tabela de backup separada: apagar o usuário e
      // os dados dele cobre tudo o que existe neste modo.
      const db = this.loadLocal();
      delete db.users[userId];
      delete db.dataByUser[userId];
      await this.clearUserSupabaseSession(userId);
      this.saveLocal();
    }
  };
}
