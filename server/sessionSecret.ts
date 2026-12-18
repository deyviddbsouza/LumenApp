import crypto from 'crypto';
import { isProductionRuntime } from './db/shared.ts';

/*
 * Segredo de sessão em módulo próprio: http.ts (assinatura do token) e
 * supabaseSessionStore.ts (chave de cifra do refresh token persistido)
 * precisam do MESMO valor no processo — inclusive o aleatório de dev,
 * que por isso é resolvido uma vez e cacheado aqui.
 *
 * SESSION_SECRET é independente e obrigatório em produção: nunca é
 * derivado de outra credencial (service role, URL do banco etc.), para
 * rotacionar uma chave não derrubar nem comprometer a outra.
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
  if (isProductionRuntime()) {
    throw new Error(
      'SESSION_SECRET não configurado em produção. Defina SESSION_SECRET ' +
        '(32+ caracteres aleatórios, independente das outras chaves).'
    );
  }
  // Só desenvolvimento local: segredo aleatório por processo. Sessões
  // não sobrevivem a reinício do servidor de dev — comportamento esperado.
  return crypto.randomBytes(32).toString('hex');
}

let cached: string | null = null;

export function getSessionSecret(): string {
  if (cached === null) cached = resolveSessionSecret();
  return cached;
}
