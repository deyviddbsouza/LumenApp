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
 * Fallback: se o Supabase não estiver configurado (dev/local), usa o
 * Map em memória com o limite normal. Se ESTIVER configurado mas a
 * chamada falhar (após 1 retry curto), o fallback é ESTRITO: no máximo
 * DEGRADED_FALLBACK_MAX tentativas por janela nesta instância — sem a
 * contagem compartilhada, manter o limite cheio por instância
 * multiplicaria a proteção distribuída pelo nº de instâncias. Degrada
 * um pouco a disponibilidade, não a segurança. Após
 * BREAKER_FAILURE_THRESHOLD falhas consecutivas, um breaker pula a RPC
 * por BREAKER_OPEN_MS (mantendo o limite estrito) para não martelar um
 * backend caído; vencido o prazo, a próxima tentativa sonda a RPC e o
 * sucesso restaura o caminho compartilhado. Falha do rate limit
 * compartilhado NUNCA derruba o login de imediato: log sanitizado (com
 * throttle) e segue no fallback. Quando a RPC responde, o resultado é
 * espelhado no Map para o fallback não recomeçar do zero se a RPC cair
 * no meio da janela.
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
/** Teto local quando o compartilhado está configurado mas falhando. */
export const DEGRADED_FALLBACK_MAX = 3;
/** Falhas consecutivas (após retry) para abrir o breaker. */
export const BREAKER_FAILURE_THRESHOLD = 3;
/** Tempo pulando a RPC com o breaker aberto (limite estrito mantido). */
export const BREAKER_OPEN_MS = 60_000;
const RPC_RETRY_DELAY_MS = 150;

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
  onFallbackError?: (err: unknown, consecutiveFailures: number) => void;
  /** Espera antes do retry único da RPC; injetável para teste. */
  retryDelayMs?: number;
}

export class SharedRateLimiter {
  private memory = new MemoryRateLimiter();
  private rpcCaller: RateLimitRpcCaller | null | undefined;
  private secret?: string;
  private now: () => number;
  private onFallbackError: (err: unknown, consecutiveFailures: number) => void;
  private retryDelayMs: number;
  private lastFallbackLogAt = 0;
  private consecutiveFailures = 0;
  private breakerOpenUntil = 0;

  constructor(options: SharedRateLimiterOptions = {}) {
    this.secret = options.secret;
    this.rpcCaller = options.rpcCaller;
    this.now = options.now ?? Date.now;
    this.retryDelayMs = options.retryDelayMs ?? RPC_RETRY_DELAY_MS;
    this.onFallbackError =
      options.onFallbackError ??
      ((err, failures) =>
        logError(
          `[Lumen RateLimit] RPC compartilhada falhou (${failures} seguida(s)), ` +
            `fallback local estrito (${DEGRADED_FALLBACK_MAX}/janela):`,
          err
        ));
  }

  /**
   * Registra uma tentativa e retorna true se deve bloquear (429).
   * Nunca lança. Sem backend compartilhado configurado: limite normal
   * em memória. Configurado mas falhando (ou breaker aberto): limite
   * local estrito, para a queda da RPC não afrouxar a proteção.
   */
  async isLimited(rawKey: string, maxHits: number, windowMs: number): Promise<boolean> {
    const keyHash = hashRateLimitKey(rawKey, this.secret);
    if (this.rpcCaller === undefined) {
      this.rpcCaller = createSupabaseRateLimitCaller();
    }
    if (!this.rpcCaller) {
      return this.memory.hit(keyHash, maxHits, windowMs, this.now()).blocked;
    }
    const degradedMax = Math.min(maxHits, DEGRADED_FALLBACK_MAX);
    if (this.now() < this.breakerOpenUntil) {
      return this.memory.hit(keyHash, degradedMax, windowMs, this.now()).blocked;
    }
    const windowSeconds = Math.max(1, Math.round(windowMs / 1000));
    try {
      let result: RateLimitResult;
      try {
        result = await this.rpcCaller(keyHash, windowSeconds, maxHits);
      } catch {
        // 1 retry curto: falha transitória única não degrada nem bloqueia.
        if (this.retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
        }
        result = await this.rpcCaller(keyHash, windowSeconds, maxHits);
      }
      this.consecutiveFailures = 0;
      this.breakerOpenUntil = 0;
      this.memory.record(keyHash, result.count, result.resetAt);
      return result.blocked;
    } catch (err) {
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= BREAKER_FAILURE_THRESHOLD) {
        this.breakerOpenUntil = this.now() + BREAKER_OPEN_MS;
      }
      const now = this.now();
      if (now - this.lastFallbackLogAt >= LOG_THROTTLE_MS) {
        this.lastFallbackLogAt = now;
        this.onFallbackError(err, this.consecutiveFailures);
      }
      return this.memory.hit(keyHash, degradedMax, windowMs, this.now()).blocked;
    }
  }
}
