import crypto from 'crypto';
import { logError } from './logError.ts';
import { getSupabaseRuntimeConfig } from './supabaseConfig.ts';

/*
 * Rate limit compartilhado entre instâncias serverless.
 *
 * Caminho principal: RPC atômica no Supabase existente
 * (public.lumen_rate_limit_hit, migração 004) via PostgREST com a
 * service role — sem Redis, sem conta/custo novo. A chave vai hasheada
 * (HMAC-SHA256 com o segredo de sessão): e-mail/IP nunca em texto puro,
 * nem na tabela, nem no log.
 *
 * Fallback: se o Supabase não estiver configurado, a tabela/RPC ainda
 * não existir (migração não aplicada) ou a chamada falhar, usa o Map em
 * memória de antes. Falha do rate limit compartilhado NUNCA derruba o
 * login: registra log sanitizado (com throttle) e segue no fallback.
 * Quando a RPC responde, o resultado é espelhado no Map para o fallback
 * não recomeçar do zero se a RPC cair no meio da janela.
 */

export interface RateLimitResult {
  blocked: boolean;
  count: number;
  /** Epoch ms em que a janela atual termina. */
  resetAt: number;
}

export type RateLimitRpcCaller = (
  keyHash: string,
  windowSeconds: number,
  maxHits: number
) => Promise<RateLimitResult>;

/** HMAC com o segredo de sessão; sem segredo, SHA-256 com domínio próprio. */
export function hashRateLimitKey(rawKey: string, secret?: string): string {
  if (secret) {
    return crypto
      .createHmac('sha256', secret)
      .update(`lumen-rate-limit-v1:${rawKey}`)
      .digest('hex');
  }
  return crypto
    .createHash('sha256')
    .update(`lumen-rate-limit-v1:${rawKey}`)
    .digest('hex');
}

/**
 * Contador em memória (fallback). Mesma semântica de antes: janela fixa
 * a partir da primeira tentativa, bloqueia quando count > max.
 */
export class MemoryRateLimiter {
  private attempts = new Map<string, { count: number; resetAt: number }>();

  hit(keyHash: string, maxHits: number, windowMs: number, now = Date.now()): RateLimitResult {
    if (this.attempts.size > 10_000) {
      for (const [key, entry] of this.attempts) {
        if (entry.resetAt <= now) this.attempts.delete(key);
      }
    }
    const entry = this.attempts.get(keyHash);
    if (!entry || entry.resetAt <= now) {
      const resetAt = now + windowMs;
      this.attempts.set(keyHash, { count: 1, resetAt });
      return { blocked: 1 > maxHits, count: 1, resetAt };
    }
    entry.count += 1;
    return { blocked: entry.count > maxHits, count: entry.count, resetAt: entry.resetAt };
  }

  /** Espelha o resultado compartilhado para o fallback não zerar a janela. */
  record(keyHash: string, count: number, resetAt: number): void {
    this.attempts.set(keyHash, { count, resetAt });
  }
}

const RPC_TIMEOUT_MS = 1_500;
const LOG_THROTTLE_MS = 60_000;

/** Caller padrão: PostgREST /rpc com service role; null se não configurado. */
export function createSupabaseRateLimitCaller(): RateLimitRpcCaller | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.serviceRoleKey) return null;
  const base = cfg.url.replace(/\/$/, '');
  return async (keyHash, windowSeconds, maxHits) => {
    const res = await fetch(`${base}/rest/v1/rpc/lumen_rate_limit_hit`, {
      method: 'POST',
      headers: {
        apikey: cfg.serviceRoleKey,
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        p_key_hash: keyHash,
        p_window_seconds: windowSeconds,
        p_max_hits: maxHits,
      }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) {
      // Sem corpo no erro: pode carregar detalhe interno do PostgREST.
      throw new Error(`rate limit RPC respondeu ${res.status}`);
    }
    const data: unknown = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    if (
      !row ||
      typeof row !== 'object' ||
      typeof (row as { blocked?: unknown }).blocked !== 'boolean' ||
      typeof (row as { hit_count?: unknown }).hit_count !== 'number'
    ) {
      throw new Error('rate limit RPC retornou formato inesperado');
    }
    const expiresAt = Date.parse(String((row as { expires_at?: unknown }).expires_at));
    return {
      blocked: (row as { blocked: boolean }).blocked,
      count: (row as { hit_count: number }).hit_count,
      resetAt: Number.isFinite(expiresAt) ? expiresAt : Date.now(),
    };
  };
}

export interface SharedRateLimiterOptions {
  secret?: string;
  /** Injetável para teste; undefined = caller padrão do Supabase. */
  rpcCaller?: RateLimitRpcCaller | null;
  now?: () => number;
  onFallbackError?: (err: unknown) => void;
}

export class SharedRateLimiter {
  private memory = new MemoryRateLimiter();
  private rpcCaller: RateLimitRpcCaller | null | undefined;
  private secret?: string;
  private now: () => number;
  private onFallbackError: (err: unknown) => void;
  private lastFallbackLogAt = 0;

  constructor(options: SharedRateLimiterOptions = {}) {
    this.secret = options.secret;
    this.rpcCaller = options.rpcCaller;
    this.now = options.now ?? Date.now;
    this.onFallbackError =
      options.onFallbackError ??
      ((err) => logError('[Lumen RateLimit] RPC compartilhada falhou, usando memória:', err));
  }

  /**
   * Registra uma tentativa e retorna true se deve bloquear (429).
   * Nunca lança: qualquer falha da RPC cai para o contador em memória.
   */
  async isLimited(rawKey: string, maxHits: number, windowMs: number): Promise<boolean> {
    const keyHash = hashRateLimitKey(rawKey, this.secret);
    if (this.rpcCaller === undefined) {
      this.rpcCaller = createSupabaseRateLimitCaller();
    }
    if (this.rpcCaller) {
      try {
        const result = await this.rpcCaller(
          keyHash,
          Math.max(1, Math.round(windowMs / 1000)),
          maxHits
        );
        this.memory.record(keyHash, result.count, result.resetAt);
        return result.blocked;
      } catch (err) {
        const now = this.now();
        if (now - this.lastFallbackLogAt >= LOG_THROTTLE_MS) {
          this.lastFallbackLogAt = now;
          this.onFallbackError(err);
        }
      }
    }
    return this.memory.hit(keyHash, maxHits, windowMs, this.now()).blocked;
  }
}
