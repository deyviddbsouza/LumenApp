import crypto from 'crypto';
import { logError } from './logError.ts';
import { getSessionSecret } from './sessionSecret.ts';
import { getSupabaseRuntimeConfig } from './supabaseConfig.ts';

/*
 * Sessões Supabase (access/refresh token do GoTrue) persistentes entre
 * instâncias serverless.
 *
 * Antes viviam só num Map do processo: instância nova (ou access token
 * vencido, ~1h) = sessão perdida em silêncio e os caminhos que dependem
 * dela (cliente RLS, sync de perfil sem admin) simplesmente não rodavam.
 *
 * Agora o refresh token é persistido CIFRADO (AES-256-GCM, chave via
 * HKDF do segredo de sessão, AAD = userId) em lumen_supabase_sessions
 * (migração 005), acessível só pelas RPCs security definer com service
 * role — mesmo padrão da 004. Nunca em texto puro, nunca em log.
 *
 * Ao precisar da sessão sem tê-la (ou vencida) em memória: carrega,
 * decifra, renova no GoTrue e salva o refresh token ROTACIONADO.
 * Concorrência: se outra instância rotacionou antes, o GoTrue responde
 * invalid_grant; recarregamos do banco uma vez e tentamos com o token
 * novo. Se continuar inválido, a linha é apagada (sessão morta).
 *
 * Fallback: tabela/RPC inexistente, Supabase sem service role ou
 * qualquer falha => comportamento anterior (só memória), sem quebrar
 * login nem as operações. Rotacionar o SESSION_SECRET torna as linhas
 * indecifráveis: elas são descartadas e o próximo login repersiste.
 */

const DOMAIN = 'lumen-supabase-session-v1';
const RPC_TIMEOUT_MS = 1_500;
const LOG_THROTTLE_MS = 60_000;
const LOAD_BREAKER_MS = 5 * 60_000;
/** Validade rolante da linha persistida, renovada a cada salvamento. */
export const PERSISTED_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Renova o access token um pouco antes de vencer. */
const ACCESS_SKEW_MS = 30_000;

export interface SupabaseSessionTokens {
  accessToken: string;
  refreshToken: string;
}

export interface EncryptedRefreshToken {
  ciphertext: string;
  iv: string;
  tag: string;
  /** ISO 8601. */
  expiresAt: string;
}

export interface SupabaseSessionBackend {
  load(userId: string): Promise<EncryptedRefreshToken | null>;
  save(userId: string, row: EncryptedRefreshToken): Promise<void>;
  remove(userId: string): Promise<void>;
}

export interface RefreshedSession extends SupabaseSessionTokens {
  expiresInSeconds?: number;
}

/** Refresh token recusado pelo GoTrue (rotacionado/revogado/expirado). */
export class InvalidRefreshTokenError extends Error {
  constructor() {
    super('refresh token inválido');
    this.name = 'InvalidRefreshTokenError';
  }
}

export type SupabaseSessionRefresher = (
  refreshToken: string
) => Promise<RefreshedSession>;

function deriveKey(secret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync('sha256', secret, DOMAIN, 'refresh-token-encryption', 32)
  );
}

export function encryptRefreshToken(
  refreshToken: string,
  secret: string,
  userId: string,
  expiresAt: string
): EncryptedRefreshToken {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  cipher.setAAD(Buffer.from(`${DOMAIN}:${userId}`, 'utf8'));
  const ciphertext = Buffer.concat([
    cipher.update(refreshToken, 'utf8'),
    cipher.final(),
  ]);
  return {
    ciphertext: ciphertext.toString('base64url'),
    iv: iv.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url'),
    expiresAt,
  };
}

/** Lança se segredo/AAD/tag não conferirem (linha adulterada ou órfã). */
export function decryptRefreshToken(
  row: EncryptedRefreshToken,
  secret: string,
  userId: string
): string {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    deriveKey(secret),
    Buffer.from(row.iv, 'base64url')
  );
  decipher.setAAD(Buffer.from(`${DOMAIN}:${userId}`, 'utf8'));
  decipher.setAuthTag(Buffer.from(row.tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

/** exp do JWT (ms) ou null se não der para ler. */
export function accessTokenExpiresAt(accessToken: string): number | null {
  const parts = accessToken.split('.');
  const payloadPart = parts[1];
  if (parts.length !== 3 || payloadPart === undefined) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(payloadPart, 'base64url').toString('utf8')
    ) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

async function rpcCall(name: string, body: Record<string, unknown>): Promise<unknown> {
  const cfg = getSupabaseRuntimeConfig();
  const base = cfg.url.replace(/\/$/, '');
  const res = await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
  });
  if (!res.ok) {
    // Sem corpo no erro: pode carregar detalhe interno do PostgREST.
    throw new Error(`sessão Supabase RPC respondeu ${res.status}`);
  }
  const text = await res.text();
  return text ? (JSON.parse(text) as unknown) : null;
}

/** Backend padrão: RPCs da migração 005 via PostgREST + service role. */
export function createSupabaseSessionBackend(): SupabaseSessionBackend | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.serviceRoleKey) return null;
  return {
    async load(userId) {
      const data = await rpcCall('lumen_supabase_session_get', {
        p_user_id: userId,
      });
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || typeof row !== 'object') return null;
      const r = row as Record<string, unknown>;
      if (
        typeof r.ciphertext !== 'string' ||
        typeof r.iv !== 'string' ||
        typeof r.tag !== 'string' ||
        typeof r.expires_at !== 'string'
      ) {
        return null;
      }
      return {
        ciphertext: r.ciphertext,
        iv: r.iv,
        tag: r.tag,
        expiresAt: r.expires_at,
      };
    },
    async save(userId, row) {
      await rpcCall('lumen_supabase_session_put', {
        p_user_id: userId,
        p_ciphertext: row.ciphertext,
        p_iv: row.iv,
        p_tag: row.tag,
        p_expires_at: row.expiresAt,
      });
    },
    async remove(userId) {
      await rpcCall('lumen_supabase_session_delete', { p_user_id: userId });
    },
  };
}

/** Renovação padrão: grant_type=refresh_token no GoTrue. */
export function createGoTrueRefresher(): SupabaseSessionRefresher | null {
  const cfg = getSupabaseRuntimeConfig();
  if (!cfg.url || !cfg.publishableKey) return null;
  const base = cfg.url.replace(/\/$/, '');
  return async (refreshToken) => {
    const res = await fetch(`${base}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: cfg.publishableKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!res.ok) {
      const code = String(data?.error_code ?? data?.error ?? '');
      if (
        res.status === 400 &&
        (code.includes('invalid_grant') ||
          code.includes('refresh_token_not_found') ||
          code.includes('refresh_token_already_used') ||
          code.includes('session_not_found'))
      ) {
        throw new InvalidRefreshTokenError();
      }
      // Sem corpo/mensagem do GoTrue no erro (pode ecoar detalhe interno).
      throw new Error(`renovação de sessão respondeu ${res.status}`);
    }
    if (
      !data ||
      typeof data.access_token !== 'string' ||
      typeof data.refresh_token !== 'string'
    ) {
      throw new Error('renovação de sessão retornou formato inesperado');
    }
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresInSeconds:
        typeof data.expires_in === 'number' ? data.expires_in : undefined,
    };
  };
}

interface MemorySession extends SupabaseSessionTokens {
  accessExpiresAt: number;
}

export interface SupabaseSessionStoreOptions {
  secret?: string;
  /** Injetável para teste; undefined = backend padrão, null = desligado. */
  backend?: SupabaseSessionBackend | null;
  refresher?: SupabaseSessionRefresher | null;
  now?: () => number;
  onError?: (err: unknown) => void;
}

export class SupabaseSessionStore {
  private memory = new Map<string, MemorySession>();
  private backend: SupabaseSessionBackend | null | undefined;
  private refresher: SupabaseSessionRefresher | null | undefined;
  private secret?: string;
  private now: () => number;
  private onError: (err: unknown) => void;
  private lastErrorLogAt = 0;
  private loadUnavailableUntil = 0;

  constructor(options: SupabaseSessionStoreOptions = {}) {
    this.secret = options.secret;
    this.backend = options.backend;
    this.refresher = options.refresher;
    this.now = options.now ?? Date.now;
    this.onError =
      options.onError ??
      ((err) =>
        logError('[Lumen Session] sessão Supabase persistida falhou:', err));
  }

  private report(err: unknown): void {
    const now = this.now();
    if (now - this.lastErrorLogAt >= LOG_THROTTLE_MS) {
      this.lastErrorLogAt = now;
      this.onError(err);
    }
  }

  private resolveBackend(): SupabaseSessionBackend | null {
    if (this.backend === undefined) {
      this.backend = createSupabaseSessionBackend();
    }
    return this.backend;
  }

  private resolveRefresher(): SupabaseSessionRefresher | null {
    if (this.refresher === undefined) {
      this.refresher = createGoTrueRefresher();
    }
    return this.refresher;
  }

  private resolveSecret(): string | null {
    if (this.secret) return this.secret;
    try {
      return getSessionSecret();
    } catch {
      return null;
    }
  }

  has(userId: string): boolean {
    return this.memory.has(userId);
  }

  private rememberMemory(
    userId: string,
    tokens: SupabaseSessionTokens,
    expiresInSeconds?: number
  ): void {
    const fromJwt = accessTokenExpiresAt(tokens.accessToken);
    this.memory.set(userId, {
      ...tokens,
      accessExpiresAt:
        fromJwt ??
        this.now() + (expiresInSeconds ?? 3600) * 1000,
    });
  }

  /**
   * Guarda em memória e persiste o refresh token cifrado. Nunca lança:
   * sem backend/segredo ou com a tabela ausente, fica só em memória
   * (comportamento anterior). Aguardar no login é de propósito —
   * fire-and-forget em serverless pode morrer com o freeze da instância.
   */
  async remember(
    userId: string,
    accessToken: string,
    refreshToken: string
  ): Promise<void> {
    if (!accessToken) return;
    this.rememberMemory(userId, { accessToken, refreshToken });
    await this.persist(userId);
  }

  /** (Re)persiste a sessão que já está em memória, se houver. */
  async persist(userId: string): Promise<void> {
    const sess = this.memory.get(userId);
    const backend = this.resolveBackend();
    const secret = this.resolveSecret();
    if (!sess?.refreshToken || !backend || !secret) return;
    try {
      await backend.save(
        userId,
        encryptRefreshToken(
          sess.refreshToken,
          secret,
          userId,
          new Date(this.now() + PERSISTED_SESSION_TTL_MS).toISOString()
        )
      );
    } catch (err) {
      this.report(err);
    }
  }

  /**
   * Sessão utilizável: memória se o access token ainda vale; senão
   * carrega a persistida e renova. Falha de rede/backend devolve a de
   * memória mesmo vencida (fallback anterior); refresh recusado de
   * forma definitiva limpa memória + linha e devolve null.
   */
  async get(userId: string): Promise<SupabaseSessionTokens | null> {
    const mem = this.memory.get(userId);
    if (mem && mem.accessExpiresAt - ACCESS_SKEW_MS > this.now()) {
      return { accessToken: mem.accessToken, refreshToken: mem.refreshToken };
    }

    const refresher = this.resolveRefresher();
    if (!refresher) return mem ?? null;

    // Candidato 1: refresh token da memória (access venceu nesta instância).
    // Candidato 2: o persistido (instância nova, ou outra rotacionou).
    let triedCiphertext: string | null = null;
    let refreshToken = mem?.refreshToken || null;
    if (!refreshToken) {
      const loaded = await this.loadPersisted(userId);
      if (!loaded) return mem ?? null;
      triedCiphertext = loaded.row.ciphertext;
      refreshToken = loaded.refreshToken;
    }

    try {
      return await this.refreshAndStore(userId, refresher, refreshToken);
    } catch (err) {
      if (!(err instanceof InvalidRefreshTokenError)) {
        this.report(err);
        return mem ?? null;
      }
    }

    // invalid_grant: outra instância pode ter rotacionado e salvo o
    // token novo. Recarrega uma vez; só tenta de novo se mudou.
    const reloaded = await this.loadPersisted(userId);
    if (reloaded && reloaded.row.ciphertext !== triedCiphertext) {
      try {
        return await this.refreshAndStore(userId, refresher, reloaded.refreshToken);
      } catch (err) {
        if (!(err instanceof InvalidRefreshTokenError)) {
          this.report(err);
          return mem ?? null;
        }
      }
    }

    // Sessão morta de verdade: limpa para não tentar de novo a cada uso.
    await this.clear(userId);
    return null;
  }

  private async refreshAndStore(
    userId: string,
    refresher: SupabaseSessionRefresher,
    refreshToken: string
  ): Promise<SupabaseSessionTokens> {
    const renewed = await refresher(refreshToken);
    this.rememberMemory(userId, renewed, renewed.expiresInSeconds);
    await this.persist(userId);
    return { accessToken: renewed.accessToken, refreshToken: renewed.refreshToken };
  }

  private async loadPersisted(
    userId: string
  ): Promise<{ row: EncryptedRefreshToken; refreshToken: string } | null> {
    const backend = this.resolveBackend();
    const secret = this.resolveSecret();
    if (!backend || !secret) return null;
    if (this.now() < this.loadUnavailableUntil) return null;
    let row: EncryptedRefreshToken | null;
    try {
      row = await backend.load(userId);
    } catch (err) {
      // Tabela/RPC ausente ou rede: não martelar a cada operação.
      this.loadUnavailableUntil = this.now() + LOAD_BREAKER_MS;
      this.report(err);
      return null;
    }
    if (!row) return null;
    if (Date.parse(row.expiresAt) <= this.now()) {
      await this.removePersisted(userId);
      return null;
    }
    try {
      return { row, refreshToken: decryptRefreshToken(row, secret, userId) };
    } catch (err) {
      // Segredo rotacionado ou linha adulterada: descarta a linha.
      this.report(err);
      await this.removePersisted(userId);
      return null;
    }
  }

  private async removePersisted(userId: string): Promise<void> {
    const backend = this.resolveBackend();
    if (!backend) return;
    try {
      await backend.remove(userId);
    } catch (err) {
      this.report(err);
    }
  }

  /** Logout/troca de senha/exclusão: apaga memória e linha. Nunca lança. */
  async clear(userId: string): Promise<void> {
    this.memory.delete(userId);
    await this.removePersisted(userId);
  }

  /** Rekey de ID local -> UUID do Auth, movendo também a linha. */
  async rekey(oldId: string, newId: string): Promise<void> {
    const sess = this.memory.get(oldId);
    if (sess) {
      this.memory.set(newId, sess);
      this.memory.delete(oldId);
      await this.persist(newId);
    }
    await this.removePersisted(oldId);
  }
}

/** Instância única do processo (a memória continua sendo cache local). */
export const supabaseSessionStore = new SupabaseSessionStore();
