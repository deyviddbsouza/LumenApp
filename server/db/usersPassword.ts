import { logNotice } from '../logError.ts';
import { throwIfRestError, toPublicProfile } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Usuários: senha e versão de sessão. */
export function withUsersPassword<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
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
  };
}
