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

  /**
   * Consulta sem incrementar: o contador conhecido (local ou espelho
   * da RPC) já passou do teto? Usado para barrar a tentativa seguinte
   * depois que as FALHAS estouraram o limite, sem contar sucessos.
   */
  peekBlocked(keyHash: string, maxHits: number, now = Date.now()): boolean {
    const entry = this.attempts.get(keyHash);
    if (!entry || entry.resetAt <= now) return false;
    return entry.count > maxHits;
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
   * O contador conhecido nesta instância (memória ou espelho do
   * último resultado da RPC) já estourou o teto? Não incrementa e
   * não chama a RPC — a RPC compartilhada só sabe incrementar
   * (migração 004, sem peek/decremento), então a checagem prévia de
   * "falhas demais" enxerga o que esta instância já viu; quem fecha
   * a conta entre instâncias é o teto de tentativas + o registro da
   * falha (que devolve bloqueado ao cruzar o limite). Ver
   * AuthRateLimiter.
   */
  peekBlocked(rawKey: string, maxHits: number): boolean {
    return this.memory.peekBlocked(
      hashRateLimitKey(rawKey, this.secret),
      maxHits,
      this.now()
    );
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
 * Rate limit de autenticação por AÇÃO (namespace próprio: estourar o
 * forgot não bloqueia o login, e vice-versa) em três baldes
 * simultâneos por janela de 15 min, mesma tabela/RPC compartilhada e
 * mesmo fallback estrito:
 *
 *   IP+e-mail — barra força bruta direta contra uma conta.
 *   e-mail    — barra ataque distribuído contra UMA conta (muitos
 *               IPs, um e-mail). O dobro do balde do par de propósito:
 *               um IP só contribui até o teto do par (depois o par
 *               bloqueia e a tentativa nem soma aqui), então travar a
 *               vítima exige vários IPs e dura no máximo o resto da
 *               janela (≤15 min) — não vira DoS fácil de um atacante só.
 *   IP        — barra password spraying/credential stuffing (um IP
 *               testando senha comum em muitos e-mails). Generoso
 *               para NAT compartilhado (casa, escritório, escola).
 *
 * LOGIN conta FALHAS, não sucessos: quem entra certo 10 vezes não é
 * bloqueado na 11ª. Como a RPC compartilhada só incrementa (sem
 * peek/decremento — migração 004), o desenho é:
 *   1. antes da tentativa, peek no espelho local dos baldes de
 *      falha (bloqueia na hora o que esta instância já viu estourar)
 *      + teto de TENTATIVAS compartilhado (o dobro do teto de
 *      falhas: folga para uso legítimo intenso, mas limita o total
 *      de senhas testadas por janela mesmo trocando de instância);
 *   2. senha errada registra a falha nos baldes compartilhados e,
 *      se ela cruzou o teto, a resposta já é 429.
 * Sucesso nunca soma nos baldes de falha. Uma migração futura com
 * peek/decremento na RPC tornaria a contagem exata entre
 * instâncias; sem ela, este é o fechamento possível sem afrouxar.
 *
 * REGISTER/FORGOT/RESET contam tentativas (o abuso é a própria
 * tentativa: spam de cadastro/e-mail, chute de token) com tetos
 * próprios — forgot bem mais estrito, porque cada tentativa pode
 * disparar e-mail para a vítima.
 *
 * REAUTH (senha atual para troca de senha/e-mail, excluir conta,
 * limpar dados, sair de todos): chave usuário+IP e usuário, também
 * contando falhas — aparelho desbloqueado na mão de terceiro não
 * vira oráculo ilimitado de senha, e o dono não é bloqueado por
 * usar as ações sensíveis várias vezes.
 *
 * Ordem de checagem com curto-circuito (par → e-mail → IP): tentativa
 * já bloqueada pelo balde mais específico NÃO infla os baldes mais
 * amplos. Sem isso, um atacante de um IP só continuaria somando no
 * balde do e-mail mesmo depois de bloqueado pelo par e travaria a
 * vítima em qualquer aparelho.
 *
 * Fallback degradado (RPC configurada mas falhando) proporcional por
 * instância (~30% do limite normal): continua estrito sem
 * transformar a queda da RPC em bloqueio imediato de todo mundo
 * atrás de um NAT.
 *
 * Chaves sempre hasheadas (HMAC) dentro do SharedRateLimiter e com
 * prefixo de ação/tipo de balde (contadores antigos sem namespace
 * simplesmente vencem em ≤15 min após o deploy). A resposta 429 é a
 * mesma mensagem genérica qualquer que seja o balde que bloqueou —
 * não revela qual limite bateu.
 */
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

/** Tetos de FALHA do login (os históricos 10/20/60). */
export const AUTH_PAIR_RATE_LIMIT_MAX = 10;
export const AUTH_EMAIL_RATE_LIMIT_MAX = 20;
export const AUTH_IP_RATE_LIMIT_MAX = 60;
export const AUTH_PAIR_DEGRADED_MAX = DEGRADED_FALLBACK_MAX;
export const AUTH_EMAIL_DEGRADED_MAX = 6;
export const AUTH_IP_DEGRADED_MAX = 18;

/** Tetos de TENTATIVA do login (sucesso incluso): o dobro das falhas. */
export const AUTH_PAIR_ATTEMPT_MAX = 20;
export const AUTH_EMAIL_ATTEMPT_MAX = 40;
export const AUTH_IP_ATTEMPT_MAX = 120;
export const AUTH_PAIR_ATTEMPT_DEGRADED_MAX = 6;
export const AUTH_EMAIL_ATTEMPT_DEGRADED_MAX = 12;
export const AUTH_IP_ATTEMPT_DEGRADED_MAX = 36;

/** Reautenticação: falhas por usuário+IP / por usuário. */
export const REAUTH_PAIR_FAILURE_MAX = 5;
export const REAUTH_USER_FAILURE_MAX = 10;
export const REAUTH_PAIR_ATTEMPT_MAX = 20;
export const REAUTH_USER_ATTEMPT_MAX = 40;

export type AuthRateLimitAction = 'login' | 'register' | 'forgot' | 'reset';

interface BucketLimits {
  pair: number;
  email: number;
  ip: number;
}

interface ActionLimits {
  attempt: BucketLimits;
  /** Só o login separa falha de tentativa; os demais contam tentativa. */
  failure?: BucketLimits;
}

const ACTION_LIMITS: Record<AuthRateLimitAction, ActionLimits> = {
  login: {
    attempt: {
      pair: AUTH_PAIR_ATTEMPT_MAX,
      email: AUTH_EMAIL_ATTEMPT_MAX,
      ip: AUTH_IP_ATTEMPT_MAX,
    },
    failure: {
      pair: AUTH_PAIR_RATE_LIMIT_MAX,
      email: AUTH_EMAIL_RATE_LIMIT_MAX,
      ip: AUTH_IP_RATE_LIMIT_MAX,
    },
  },
  register: { attempt: { pair: 10, email: 10, ip: 30 } },
  // Forgot dispara e-mail: bem mais estrito que o login.
  forgot: { attempt: { pair: 5, email: 10, ip: 20 } },
  reset: { attempt: { pair: 10, email: 10, ip: 30 } },
};

/** Degradado proporcional (~30%, mínimo 1) para qualquer teto. */
function degradedFor(max: number): number {
  return Math.max(1, Math.round(max * 0.3));
}

export class AuthRateLimiter {
  private limiter: SharedRateLimiter;

  constructor(options: SharedRateLimiterOptions = {}) {
    this.limiter = new SharedRateLimiter(options);
  }

  /** Isolamento entre testes: ver SharedRateLimiter.resetMemory. */
  resetMemory(): void {
    this.limiter.resetMemory();
  }

  private keys(action: AuthRateLimitAction, kind: 'attempt' | 'failure', ip: string, email: string) {
    return {
      pair: `${action}:${kind}:pair:${ip}|${email}`,
      email: `${action}:${kind}:email:${email}`,
      ip: `${action}:${kind}:ip:${ip}`,
    };
  }

  /** Soma 1 nos baldes (par → e-mail → IP, curto-circuito). */
  private async hitBuckets(
    keys: { pair: string; email: string; ip: string },
    limits: BucketLimits,
    hasEmail: boolean
  ): Promise<boolean> {
    if (
      await this.limiter.isLimited(
        keys.pair,
        limits.pair,
        AUTH_RATE_LIMIT_WINDOW_MS,
        degradedFor(limits.pair)
      )
    ) {
      return true;
    }
    if (
      hasEmail &&
      (await this.limiter.isLimited(
        keys.email,
        limits.email,
        AUTH_RATE_LIMIT_WINDOW_MS,
        degradedFor(limits.email)
      ))
    ) {
      return true;
    }
    return this.limiter.isLimited(
      keys.ip,
      limits.ip,
      AUTH_RATE_LIMIT_WINDOW_MS,
      degradedFor(limits.ip)
    );
  }

  /**
   * Registra uma tentativa da ação e retorna true se deve bloquear
   * (429). `email` null/vazio (ex.: reset-password, em que o e-mail
   * só é conhecido depois de validar o token) pula o balde por
   * e-mail — um balde global de "sem e-mail" travaria todo mundo — e
   * valem só par e IP. No login, antes de contar a tentativa,
   * confere o espelho local das falhas: quem já estourou o teto de
   * senhas erradas é barrado sem gastar scrypt. Nunca lança.
   */
  async isLimited(
    ip: string,
    email: string | null,
    action: AuthRateLimitAction = 'login'
  ): Promise<boolean> {
    const normalizedEmail = (email ?? '').trim().toLowerCase();
    const limits = ACTION_LIMITS[action];
    if (limits.failure) {
      const failureKeys = this.keys(action, 'failure', ip, normalizedEmail);
      if (
        this.limiter.peekBlocked(failureKeys.pair, limits.failure.pair) ||
        (normalizedEmail &&
          this.limiter.peekBlocked(failureKeys.email, limits.failure.email)) ||
        this.limiter.peekBlocked(failureKeys.ip, limits.failure.ip)
      ) {
        return true;
      }
    }
    return this.hitBuckets(
      this.keys(action, 'attempt', ip, normalizedEmail),
      limits.attempt,
      Boolean(normalizedEmail)
    );
  }

  /**
   * Registra uma FALHA de login (senha errada) nos baldes
   * compartilhados e retorna true se ela cruzou algum teto — aí a
   * resposta desta tentativa já é 429 e as seguintes são barradas
   * no peek/teto de tentativas. Sucesso nunca chama isto: é o que
   * impede 10 logins certos de bloquearem o 11º. Nunca lança.
   */
  async recordFailure(
    ip: string,
    email: string | null,
    action: AuthRateLimitAction = 'login'
  ): Promise<boolean> {
    const limits = ACTION_LIMITS[action];
    if (!limits.failure) return false;
    const normalizedEmail = (email ?? '').trim().toLowerCase();
    return this.hitBuckets(
      this.keys(action, 'failure', ip, normalizedEmail),
      limits.failure,
      Boolean(normalizedEmail)
    );
  }

  private reauthKeys(kind: 'attempt' | 'failure', userId: string, ip: string) {
    return {
      pair: `reauth:${kind}:pair:${userId}|${ip}`,
      user: `reauth:${kind}:user:${userId}`,
    };
  }

  /**
   * Tentativa de reautenticação (senha atual em ação sensível):
   * peek das falhas + teto de tentativas, chave usuário+IP e
   * usuário. True = bloquear com 429 antes de conferir a senha.
   */
  async isReauthLimited(userId: string, ip: string): Promise<boolean> {
    const failureKeys = this.reauthKeys('failure', userId, ip);
    if (
      this.limiter.peekBlocked(failureKeys.pair, REAUTH_PAIR_FAILURE_MAX) ||
      this.limiter.peekBlocked(failureKeys.user, REAUTH_USER_FAILURE_MAX)
    ) {
      return true;
    }
    const attemptKeys = this.reauthKeys('attempt', userId, ip);
    if (
      await this.limiter.isLimited(
        attemptKeys.pair,
        REAUTH_PAIR_ATTEMPT_MAX,
        AUTH_RATE_LIMIT_WINDOW_MS,
        degradedFor(REAUTH_PAIR_ATTEMPT_MAX)
      )
    ) {
      return true;
    }
    return this.limiter.isLimited(
      attemptKeys.user,
      REAUTH_USER_ATTEMPT_MAX,
      AUTH_RATE_LIMIT_WINDOW_MS,
      degradedFor(REAUTH_USER_ATTEMPT_MAX)
    );
  }

  /**
   * Senha atual errada numa ação sensível: soma nos baldes de falha
   * (usuário+IP e usuário) e retorna true se cruzou o teto (429 já
   * nesta resposta). Senha certa nunca soma aqui.
   */
  async recordReauthFailure(userId: string, ip: string): Promise<boolean> {
    const keys = this.reauthKeys('failure', userId, ip);
    if (
      await this.limiter.isLimited(
        keys.pair,
        REAUTH_PAIR_FAILURE_MAX,
        AUTH_RATE_LIMIT_WINDOW_MS,
        degradedFor(REAUTH_PAIR_FAILURE_MAX)
      )
    ) {
      return true;
    }
    return this.limiter.isLimited(
      keys.user,
      REAUTH_USER_FAILURE_MAX,
      AUTH_RATE_LIMIT_WINDOW_MS,
      degradedFor(REAUTH_USER_FAILURE_MAX)
    );
  }
}
