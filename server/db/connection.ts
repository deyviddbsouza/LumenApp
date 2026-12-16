import { Pool } from 'pg';
import { ensureSupabaseSchema } from '../schema.ts';
import { logNotice } from '../logError.ts';
import { sanitizePgErrorMessage } from '../logError.ts';
import { createSupabaseAdminClient } from '../supabaseConfig.ts';
import { getSupabaseRuntimeConfig } from '../supabaseConfig.ts';
import { type DatabaseProvider, isProductionRuntime, UUID_REGEX } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { parsePostgresConnectionString, type ParsedPgConfig } from './pgConfig.ts';
import { withConnectionSessions } from './connectionSessions.ts';

export {
  parsePostgresConnectionString,
  type ParsedPgConfig,
  type ParsedPgDiagnostic,
} from './pgConfig.ts';

/** Conexão (Postgres/REST) e diagnóstico. */
function withConnectionCore<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    async init(): Promise<void> {
      const cfg = getSupabaseRuntimeConfig();
      this.supabaseAdmin = createSupabaseAdminClient();
      this.lastPgError = null;

      if (cfg.dbUrl) {
        const { config: parsed, reason } = parsePostgresConnectionString(cfg.dbUrl);
        if (!parsed) {
          this.lastPgError =
            reason ||
            'Formato de URI PostgreSQL incompleto ou host inválido (use a Connection String completa do Supabase).';
          console.log(`[Lumen DB] Notice: ${this.lastPgError}`);
        } else {
          const candidates: ParsedPgConfig[] = [parsed];
          if (parsed.password.startsWith('[') && parsed.password.endsWith(']') && parsed.password.length > 2) {
            candidates.push({
              ...parsed,
              password: parsed.password.slice(1, -1),
            });
          }
          const hostMatch = this.getProjectHost()?.match(/^([a-z0-9-]+)\.supabase\.co$/i);
          if (
            hostMatch &&
            parsed.host.includes('.pooler.supabase.com') &&
            parsed.user === 'postgres'
          ) {
            const refUser = `postgres.${hostMatch[1]}`;
            candidates.push({ ...parsed, user: refUser });
            if (parsed.password.startsWith('[') && parsed.password.endsWith(']') && parsed.password.length > 2) {
              candidates.push({
                ...parsed,
                user: refUser,
                password: parsed.password.slice(1, -1),
              });
            }
          }

          let connected = false;
          for (const candidate of candidates) {
            let candidatePool: Pool | null = null;
            try {
              candidatePool = new Pool({
                user: candidate.user,
                password: candidate.password,
                host: candidate.host,
                port: candidate.port,
                database: candidate.database,
                ssl:
                  candidate.host === 'localhost' || candidate.host === '127.0.0.1'
                    ? false
                    : {
                        // Verificação de certificado ligada por padrão.
                        // SUPABASE_DB_CA_CERT: PEM da CA do Supabase (se a
                        // cadeia pública não bastar). Só desative com
                        // SUPABASE_DB_SSL_REJECT_UNAUTHORIZED=false em
                        // ambiente controlado — isso abre espaço p/ MITM.
                        rejectUnauthorized:
                          process.env.SUPABASE_DB_SSL_REJECT_UNAUTHORIZED !==
                          'false',
                        ...(process.env.SUPABASE_DB_CA_CERT
                          ? {
                              ca: process.env.SUPABASE_DB_CA_CERT.replace(
                                /\\n/g,
                                '\n'
                              ),
                            }
                          : {}),
                      },
                max: process.env.VERCEL ? 3 : 10,
                connectionTimeoutMillis: process.env.VERCEL ? 4500 : 6000,
              });
              candidatePool.on('error', (err) => {
                logNotice('[Lumen DB] Idle Postgres pool notice:', err);
              });

              await ensureSupabaseSchema(candidatePool);
              this.pool = candidatePool;
              this.pgReady = true;
              this.lastPgError = null;
              this.supabaseRestReady = Boolean(this.supabaseAdmin);
              console.log('[Lumen DB] Connected to PostgreSQL and synchronized tables.');
              await this.migrateLocalStoreToSupabase().catch((err) => {
                this.lastPgError = sanitizePgErrorMessage(
                  err instanceof Error ? err.message : String(err)
                );
                console.log('[Lumen DB] Background local-to-Postgres sync notice:', this.lastPgError);
              });
              connected = true;
              break;
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              this.lastPgError = sanitizePgErrorMessage(message);
              if (candidatePool) {
                await candidatePool.end().catch(() => {});
              }
              this.pool = null;
              this.pgReady = false;
            }
          }

          if (connected) {
            return;
          }
          console.log('[Lumen DB] Isolated backup store active.');
        }
      }

      if (this.supabaseAdmin) {
        try {
          const { error } = await this.supabaseAdmin
            .from('lumen_users')
            .select('id')
            .limit(1);
          if (!error) {
            this.supabaseRestReady = true;
            console.log('[Lumen DB] Connected via REST API.');
            await this.migrateLocalStoreToSupabase().catch((err) => {
              logNotice('[Lumen DB] Background local-to-REST sync notice:', err);
            });
            return;
          }
          logNotice('[Lumen DB] REST table check notice:', error);
        } catch (err) {
          logNotice('[Lumen DB] REST init notice:', err);
        }
      }

      if (cfg.url && cfg.publishableKey) {
        console.log('[Lumen DB] External Auth configured via environment variables.');
      }

      if (isProductionRuntime()) {
        // Em produção, nunca degradar para arquivo efêmero (/tmp): o
        // middleware responde 503 até Postgres/REST voltarem.
        console.error(
          '[Lumen DB] Postgres e REST indisponíveis em produção; API responderá 503.'
        );
        return;
      }

      this.loadLocal();
    }

    hasDbUrlConfigured(): boolean {
      return Boolean(getSupabaseRuntimeConfig().dbUrl);
    }

    getLastPostgresError(): string | null {
      return this.lastPgError;
    }

    setLastAuthError(msg: string | null): void {
      this.lastAuthError = msg ? msg.slice(0, 200) : null;
    }

    getLastAuthError(): string | null {
      return this.lastAuthError;
    }

    async getRowCountDiagnostics(): Promise<{
      lumenUsersCount: number | null;
      lumenUuidUsersCount: number | null;
      authUsersCount: number | null;
    }> {
      if (!this.isPostgresActive() || !this.pool) {
        return {
          lumenUsersCount: null,
          lumenUuidUsersCount: null,
          authUsersCount: null,
        };
      }
      let lumenUsersCount: number | null = null;
      let lumenUuidUsersCount: number | null = null;
      let authUsersCount: number | null = null;
      try {
        const r1 = await this.pool.query(
          `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE id !~ '^usr_')::int AS uuids FROM public.lumen_users`
        );
        lumenUsersCount = r1.rows[0]?.total ?? 0;
        lumenUuidUsersCount = r1.rows[0]?.uuids ?? 0;
      } catch {
        // ignore
      }
      try {
        const r2 = await this.pool.query(`SELECT COUNT(*)::int AS total FROM auth.users`);
        authUsersCount = r2.rows[0]?.total ?? 0;
      } catch {
        // ignore if auth schema isn't readable
      }
      return { lumenUsersCount, lumenUuidUsersCount, authUsersCount };
    }

    async isUserInAuthUsers(userId: string): Promise<boolean> {
      if (!UUID_REGEX.test(userId)) return false;
      if (this.isPostgresActive() && this.pool) {
        try {
          const res = await this.pool.query(
            `SELECT 1 FROM auth.users WHERE id = $1::uuid LIMIT 1`,
            [userId]
          );
          return res.rows.length > 0;
        } catch {
          // fallback if auth schema query is restricted
        }
      }
      return true;
    }

    async isAuthEmailUnconfirmed(email: string): Promise<boolean> {
      const normalized = email.trim().toLowerCase();
      if (!normalized || !this.isPostgresActive() || !this.pool) return false;
      try {
        const res = await this.pool.query(
          `SELECT email_confirmed_at FROM auth.users WHERE LOWER(BTRIM(email)) = $1 LIMIT 1`,
          [normalized]
        );
        if (res.rows.length === 0) return false;
        return res.rows[0].email_confirmed_at == null;
      } catch {
        return false;
      }
    }

    getProjectHost(): string | null {
      const cfg = getSupabaseRuntimeConfig();
      if (!cfg.url) return null;
      try {
        return new URL(cfg.url).host;
      } catch {
        return null;
      }
    }

    isPostgresActive(): boolean {
      return this.pgReady && this.pool !== null;
    }

    isSupabaseRestActive(): boolean {
      return !this.isPostgresActive() && this.supabaseRestReady && this.supabaseAdmin !== null;
    }

    isSupabaseAuthConfigured(): boolean {
      const cfg = getSupabaseRuntimeConfig();
      return Boolean(cfg.url && cfg.publishableKey);
    }

    isSupabaseActive(): boolean {
      return this.isPostgresActive() || this.isSupabaseRestActive();
    }

    /** true quando em produção sem Postgres nem REST (não usar /tmp). */
    isStorageUnavailableInProduction(): boolean {
      return isProductionRuntime() && !this.isSupabaseActive();
    }

    getProvider(): DatabaseProvider {
      if (this.isPostgresActive()) return 'supabase_postgres';
      if (this.isSupabaseRestActive()) return 'supabase_rest';
      if (this.isSupabaseAuthConfigured()) return 'supabase_auth_only';
      return 'isolated_local';
    }
  };
}

/** Conexão, diagnóstico e sessões Supabase (composto). */
export function withConnection<TBase extends DbConstructor>(Base: TBase) {
  return withConnectionSessions(withConnectionCore(Base));
}
