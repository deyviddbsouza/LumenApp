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
     * invalida todos os tokens emitidos antes (logout-all/troca de senha/e-mail).
     * Persistida em lumen_users.session_version (migração 007; o
     * bootstrap Postgres também cria a coluna). FAIL-CLOSED: erro de
     * banco propaga em vez de devolver a versão em memória — devolver
     * versão velha em silêncio ressuscitaria sessão revogada em outra
     * instância. A memória só entra como piso (max), nunca como fonte
     * única quando há banco.
     */
    async getSessionVersion(userId: string): Promise<number> {
      const memoryVersion = this.sessionVersions.get(userId) ?? 0;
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
        throwIfRestError(error, 'Erro ao validar sessão');
        if (!data || data.length === 0) return memoryVersion;
        return Math.max(
          memoryVersion,
          Number((data[0] as Record<string, unknown>).session_version ?? 0)
        );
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
          const { error } = await this.supabaseAdmin
            .from('lumen_users')
            .update({ session_version: next, updated_at: new Date().toISOString() })
            .eq('id', userId);
          // Erro ignorado aqui = revogação que só vale nesta instância.
          throwIfRestError(error, 'Erro ao invalidar sessões');
        } else {
          const db = this.loadLocal();
          if (db.users[userId]) {
            db.users[userId].sessionVersion = next;
            this.saveLocal();
          }
        }
      } catch (err) {
        // Propaga: quem chamou (logout-all/troca de senha/reset) precisa
        // saber que a revogação não persistiu, em vez de fingir sucesso.
        logNotice('[Lumen DB] Session version persist notice:', err);
        throw err;
      }
      return next;
    }
  };
}
