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

  /** Zera os contadores em memória (isolamento entre testes). */
  clear(): void {
    this.attempts.clear();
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
            `fallback local estrito por instância:`,
          err
        ));
  }

  /**
   * Zera só o fallback em memória e o breaker. Os contadores
   * compartilhados (RPC) não são tocados — em produção ninguém chama
   * isto; existe para o teste de spraying não vazar o balde por IP
   * (127.0.0.1) para os outros arquivos da suíte, cuja ordem de
   * execução não é garantida.
   */
  resetMemory(): void {
    this.memory.clear();
    this.consecutiveFailures = 0;
    this.breakerOpenUntil = 0;
  }

  /**
   * Registra uma tentativa e retorna true se deve bloquear (429).
   * Nunca lança. Sem backend compartilhado configurado: limite normal
   * em memória. Configurado mas falhando (ou breaker aberto): limite
   * local estrito (`degradedMaxHits`, padrão DEGRADED_FALLBACK_MAX),
   * para a queda da RPC não afrouxar a proteção.
   */
  async isLimited(
    rawKey: string,
    maxHits: number,
    windowMs: number,
    degradedMaxHits: number = DEGRADED_FALLBACK_MAX
  ): Promise<boolean> {
    const keyHash = hashRateLimitKey(rawKey, this.secret);
    if (this.rpcCaller === undefined) {
      this.rpcCaller = createSupabaseRateLimitCaller();
    }
    if (!this.rpcCaller) {
      return this.memory.hit(keyHash, maxHits, windowMs, this.now()).blocked;
    }
    const degradedMax = Math.min(maxHits, degradedMaxHits);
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

/*
 * Rate limit de autenticação em três baldes simultâneos (janela de
 * 15 min, mesma tabela/RPC compartilhada e mesmo fallback estrito):
 *
 *   IP+e-mail: 10 — o limite histórico; barra força bruta direta.
 *   e-mail:    20 — barra ataque distribuído contra UMA conta (muitos
 *                   IPs, um e-mail). É o dobro do balde IP+e-mail de
 *                   propósito: um único IP só consegue contribuir com
 *                   10 para este balde (depois o par bloqueia e a
 *                   tentativa nem é contada aqui), então travar a
 *                   vítima exige pelo menos 2 IPs e o bloqueio dura no
 *                   máximo o resto da janela (≤15 min) — não vira DoS
 *                   fácil de um atacante só. Ao mesmo tempo, 20
 *                   tentativas/15 min é folga de sobra para o dono
 *                   errando a senha em vários aparelhos.
 *   IP:        60 — barra password spraying/credential stuffing (um
 *                   IP testando senha comum em muitos e-mails: cada
 *                   par IP+e-mail teria contador próprio e nunca
 *                   bloquearia). Generoso para NAT compartilhado
 *                   (casa, escritório, escola): 60 tentativas de
 *                   autenticação em 15 min somando todo mundo atrás
 *                   do mesmo IP público.
 *
 * Ordem de checagem com curto-circuito (par → e-mail → IP): tentativa
 * já bloqueada pelo balde mais específico NÃO infla os baldes mais
 * amplos. Sem isso, um atacante de um IP só continuaria somando no
 * balde do e-mail mesmo depois de bloqueado pelo par e travaria a
 * vítima em qualquer aparelho. O custo é até 3 chamadas à RPC por
 * tentativa (sequenciais); autenticação já paga DB + scrypt, e o
 * curto-circuito economiza chamadas justamente sob ataque.
 *
 * Fallback degradado (RPC configurada mas falhando) proporcional por
 * instância — 3/6/18, a mesma fração (~30%) do limite normal que o
 * balde do par já usava: continua estrito sem transformar a queda da
 * RPC em bloqueio imediato de todo mundo atrás de um NAT.
 *
 * Chaves sempre hasheadas (HMAC) dentro do SharedRateLimiter; os
 * prefixos ip:/email: separam os baldes novos e a chave do par mantém
 * o formato histórico `${ip}|${email}` (contadores em andamento não
 * resetam no deploy). A resposta 429 é a mesma mensagem genérica
 * qualquer que seja o balde que bloqueou — não revela qual limite
 * bateu.
 */
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const AUTH_PAIR_RATE_LIMIT_MAX = 10;
export const AUTH_EMAIL_RATE_LIMIT_MAX = 20;
export const AUTH_IP_RATE_LIMIT_MAX = 60;
export const AUTH_PAIR_DEGRADED_MAX = DEGRADED_FALLBACK_MAX;
export const AUTH_EMAIL_DEGRADED_MAX = 6;
export const AUTH_IP_DEGRADED_MAX = 18;

export class AuthRateLimiter {
  private limiter: SharedRateLimiter;

  constructor(options: SharedRateLimiterOptions = {}) {
    this.limiter = new SharedRateLimiter(options);
  }

  /** Isolamento entre testes: ver SharedRateLimiter.resetMemory. */
  resetMemory(): void {
    this.limiter.resetMemory();
  }

  /**
   * Registra uma tentativa de autenticação e retorna true se algum
   * balde bloquear. `email` null/vazio (ex.: reset-password, em que o
   * e-mail só é conhecido depois de validar o token) pula o balde por
   * e-mail — um balde global de "sem e-mail" travaria todo mundo — e
   * vale só par (IP+sem-e-mail) e IP. Nunca lança.
   */
  async isLimited(ip: string, email: string | null): Promise<boolean> {
    const normalizedEmail = (email ?? '').trim().toLowerCase();
    const pairBlocked = await this.limiter.isLimited(
      `${ip}|${normalizedEmail}`,
      AUTH_PAIR_RATE_LIMIT_MAX,
      AUTH_RATE_LIMIT_WINDOW_MS,
      AUTH_PAIR_DEGRADED_MAX
    );
    if (pairBlocked) return true;
    if (normalizedEmail) {
      const emailBlocked = await this.limiter.isLimited(
        `email:${normalizedEmail}`,
        AUTH_EMAIL_RATE_LIMIT_MAX,
        AUTH_RATE_LIMIT_WINDOW_MS,
        AUTH_EMAIL_DEGRADED_MAX
      );
      if (emailBlocked) return true;
    }
    return this.limiter.isLimited(
      `ip:${ip}`,
      AUTH_IP_RATE_LIMIT_MAX,
      AUTH_RATE_LIMIT_WINDOW_MS,
      AUTH_IP_DEGRADED_MAX
    );
  }
}
