import crypto from 'crypto';
import { isProductionRuntime } from './db/shared.ts';
import { getSupabaseRuntimeConfig } from './supabaseConfig.ts';

/*
 * Segredo de sessão em módulo próprio: http.ts (assinatura do token) e
 * supabaseSessionStore.ts (chave de cifra do refresh token persistido)
 * precisam do MESMO valor no processo — inclusive o aleatório de dev,
 * que por isso é resolvido uma vez e cacheado aqui.
 */

export function resolveSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) {
    if (isProductionRuntime() && explicit.length < 32) {
      throw new Error(
        'SESSION_SECRET muito curto para produção (mínimo 32 caracteres).'
      );
    }
    return explicit;
  }
  const cfg = getSupabaseRuntimeConfig();
  // Só derivar de segredos de verdade (service role / URL do banco).
  // Publishable key e VERCEL_URL são públicos: derivar deles permitiria
  // forjar tokens.
  const seed = cfg.serviceRoleKey || cfg.dbUrl;
  if (seed) {
    return crypto
      .createHash('sha256')
      .update(`lumen-session-v1:${cfg.url}:${seed}`)
      .digest('hex');
  }
  if (isProductionRuntime()) {
    throw new Error(
      'SESSION_SECRET não configurado em produção. Defina SESSION_SECRET ' +
        '(32+ caracteres) ou SUPABASE_SERVICE_ROLE_KEY/SUPABASE_DB_URL.'
    );
  }
  return crypto.randomBytes(32).toString('hex');
}

let cached: string | null = null;

export function getSessionSecret(): string {
  if (cached === null) cached = resolveSessionSecret();
  return cached;
}
