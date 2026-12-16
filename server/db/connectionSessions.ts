import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAnonClient } from '../supabaseConfig.ts';
import { createSupabaseUserClient } from '../supabaseConfig.ts';
import { supabaseSessionStore } from '../supabaseSessionStore.ts';
import type { DbConstructor } from './base.ts';

/** Conexão: sessões Supabase do usuário (cache + persistência cifrada). */
export function withConnectionSessions<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    // Sessão Supabase: memória é cache; o refresh token persiste
    // cifrado (migração 005) e é renovado entre instâncias. Ver
    // server/supabaseSessionStore.ts. Nenhum método lança por falha
    // da persistência — o fallback é o comportamento anterior.
    async setUserSupabaseSession(
      userId: string,
      accessToken: string,
      refreshToken: string
    ): Promise<void> {
      await supabaseSessionStore.remember(userId, accessToken, refreshToken);
    }

    async persistUserSupabaseSession(userId: string): Promise<void> {
      await supabaseSessionStore.persist(userId);
    }

    async clearUserSupabaseSession(userId: string): Promise<void> {
      await supabaseSessionStore.clear(userId);
    }

    hasUserSupabaseSession(userId: string): boolean {
      return supabaseSessionStore.has(userId);
    }

    async getUserSupabaseSession(
      userId: string
    ): Promise<{ accessToken: string; refreshToken: string } | null> {
      return supabaseSessionStore.get(userId);
    }

    async getUserRlsClient(userId: string): Promise<SupabaseClient | null> {
      const sess = await supabaseSessionStore.get(userId);
      if (!sess) return null;
      return createSupabaseUserClient(sess.accessToken);
    }

    async checkSupabaseTablesReady(userId?: string): Promise<boolean> {
      if (this.isPostgresActive()) return true;
      const client =
        this.supabaseAdmin ??
        (userId ? await this.getUserRlsClient(userId) : null) ??
        createSupabaseAnonClient();
      if (!client) return false;
      try {
        const { error } = await client.from('lumen_users').select('id').limit(1);
        // 42P01 / PGRST205 means table not found in schema cache
        if (!error) return true;
        const msg = error.message?.toLowerCase() ?? '';
        if (
          msg.includes('could not find the table') ||
          msg.includes('does not exist') ||
          msg.includes('relation')
        ) {
          return false;
        }
        // If RLS blocks anon select (401/403/permission denied), table actually EXISTS!
        return (
          msg.includes('permission denied') ||
          msg.includes('row-level security') ||
          msg.includes('jwt')
        );
      } catch {
        return false;
      }
    }
  };
}
