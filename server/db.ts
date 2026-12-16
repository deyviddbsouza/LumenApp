import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureSupabaseSchema } from './schema.ts';
import { logError, logNotice, sanitizePgErrorMessage } from './logError.ts';
import {
  createSupabaseAdminClient,
  createSupabaseAnonClient,
  createSupabaseUserClient,
  getSupabaseRuntimeConfig,
} from './supabaseConfig.ts';
import type {
  Account,
  Budget,
  CreditCard,
  CustomCategory,
  Goal,
  ProfileCustomField,
  Subscription,
  Transaction,
} from '../src/types/lumen.ts';
import {
  FALLBACK_CATEGORY,
  countCategoryUsage,
  moveCategoryRecordsToFallback,
  renameCategoryInRecords,
  validateCategoryInput,
  type CategoryUsage,
} from '../src/utils/categories.ts';
import { applyGoalContribution } from '../src/utils/planningInsights.ts';
import {
  purgeExpiredInList,
  restoreInList,
  softDeleteCutoffISO,
  softDeleteInList,
  visibleTransactions,
} from '../src/utils/softDelete.ts';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
  phone?: string;
  city?: string;
  occupation?: string;
  birthDate?: string;
  monthlyIncomeCents?: number | null;
  bio?: string;
  customFields: ProfileCustomField[];
  createdAt: string;
  updatedAt?: string;
}

export interface UserProfilePatch {
  name?: string;
  email?: string;
  avatarColor?: string;
  phone?: string | null;
  city?: string | null;
  occupation?: string | null;
  birthDate?: string | null;
  monthlyIncomeCents?: number | null;
  bio?: string | null;
  customFields?: ProfileCustomField[];
}

export interface UserFinancialData {
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  subscriptions: Subscription[];
  budgets: Budget[];
  goals: Goal[];
  categories: CustomCategory[];
}

export type DatabaseProvider =
  | 'supabase_postgres'
  | 'supabase_rest'
  | 'supabase_auth_only'
  | 'isolated_local';

export interface SyncResult {
  provider: DatabaseProvider;
  synced: boolean;
  supabaseAuthConfigured: boolean;
  supabaseAuthSynced: boolean;
  tablesReady: boolean;
  tablesCount: number;
  syncedRecords: number;
  projectHost: string | null;
  syncedAt: string;
}

interface StoredUserRecord extends UserProfile {
  passwordHash: string;
  sessionVersion?: number;
}

/** Erro com status HTTP, mapeado pelo middleware de erro do Express. */
export class DbHttpError extends Error {
  statusCode: number;
  code?: string;
  constructor(statusCode: number, message: string, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

/**
 * Propaga erro do PostgREST em vez de responder sucesso silencioso.
 * O detalhe original (tabela/coluna/constraint) fica só no log do
 * servidor, sanitizado; o cliente recebe mensagem genérica por
 * contexto, mantendo o status mapeado (409/404/500).
 */
export function throwIfRestError(
  error: { message?: string; code?: string } | null | undefined,
  context: string
): void {
  if (!error) return;
  const statusCode =
    error.code === '23505' ? 409 : error.code === 'PGRST116' ? 404 : 500;
  logError(`[Lumen DB] REST error (${context}):`, error);
  const safeContext = context.replace(/\blumen_[a-z_]+\b/g, 'dados');
  const clientMessage =
    statusCode === 409
      ? 'Registro já existente.'
      : statusCode === 404
        ? 'Registro não encontrado.'
        : `${safeContext}. Tente novamente.`;
  throw new DbHttpError(statusCode, clientMessage, error.code);
}

const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;

/** IDs interpolados em filtros .or() do PostgREST precisam ser seguros. */
export function assertSafeId(id: string, label = 'identificador'): string {
  if (!SAFE_ID_REGEX.test(id)) {
    throw new DbHttpError(400, `${label} inválido.`);
  }
  return id;
}

interface LocalDatabaseFile {
  users: Record<string, StoredUserRecord>;
  dataByUser: Record<string, UserFinancialData>;
}

interface UserSupabaseSession {
  accessToken: string;
  refreshToken: string;
}

const LOCAL_DB_PATH = process.env.VERCEL
  ? '/tmp/.lumen_server_data.json'
  : path.resolve(process.cwd(), '.lumen_server_data.json');

const AVATAR_COLORS = ['#0F172A', '#334155', '#B45309', '#0F766E', '#1D4ED8', '#7C3AED'];

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseCustomFields(raw: unknown): ProfileCustomField[] {
  if (!raw) return [];
  const arr =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw);
          } catch {
            return [];
          }
        })()
      : raw;
  if (!Array.isArray(arr)) return [];
  return arr
    .filter(
      (item): item is ProfileCustomField =>
        Boolean(item && typeof item.label === 'string' && typeof item.value === 'string')
    )
    .map((item) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `pf_${crypto.randomUUID()}`,
      label: item.label.trim(),
      value: item.value.trim(),
    }))
    .filter((item) => item.label.length > 0 && item.value.length > 0);
}

function mapRowToProfile(r: Record<string, unknown>): UserProfile {
  return {
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    avatarColor: String(r.avatar_color ?? '#0F172A'),
    phone: r.phone ? String(r.phone) : undefined,
    city: r.city ? String(r.city) : undefined,
    occupation: r.occupation ? String(r.occupation) : undefined,
    birthDate: r.birth_date ? String(r.birth_date) : undefined,
    monthlyIncomeCents:
      r.monthly_income_cents !== null && r.monthly_income_cents !== undefined
        ? Number(r.monthly_income_cents)
        : null,
    bio: r.bio ? String(r.bio) : undefined,
    customFields: parseCustomFields(r.custom_fields),
    createdAt: r.created_at
      ? new Date(String(r.created_at)).toISOString()
      : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : undefined,
  };
}

function toPublicProfile(u: StoredUserRecord): UserProfile {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    avatarColor: u.avatarColor || '#0F172A',
    phone: u.phone,
    city: u.city,
    occupation: u.occupation,
    birthDate: u.birthDate,
    monthlyIncomeCents: u.monthlyIncomeCents ?? null,
    bio: u.bio,
    customFields: Array.isArray(u.customFields) ? u.customFields : [],
    createdAt: u.createdAt,
    updatedAt: u.updatedAt ?? u.createdAt,
  };
}

export function toUserMetadataPayload(profile: Partial<UserProfile>) {
  return {
    name: profile.name,
    avatar_color: profile.avatarColor ?? '#0F172A',
    phone: profile.phone ?? null,
    city: profile.city ?? null,
    occupation: profile.occupation ?? null,
    birth_date: profile.birthDate ?? null,
    monthly_income_cents: profile.monthlyIncomeCents ?? null,
    bio: profile.bio ?? null,
    custom_fields: profile.customFields ?? [],
  };
}

export function createEmptyUserData(): UserFinancialData {
  return {
    accounts: [],
    cards: [],
    transactions: [],
    subscriptions: [],
    budgets: [],
    goals: [],
    categories: [],
  };
}

/** Colunas de transação devolvidas ao cliente (sem deleted_at). */
const TRANSACTION_COLUMNS =
  'id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes';

function mapRowToTransaction(r: Record<string, unknown>): Transaction {
  return {
    id: String(r.id),
    title: String(r.title),
    amountCents: Number(r.amount_cents),
    type: r.type as Transaction['type'],
    category: String(r.category),
    accountId: String(r.account_id),
    targetAccountId: r.target_account_id ? String(r.target_account_id) : undefined,
    cardId: r.card_id ? String(r.card_id) : undefined,
    date: String(r.date),
    status: r.status as Transaction['status'],
    isRecurring: Boolean(r.is_recurring),
    installmentCurrent:
      r.installment_current !== null && r.installment_current !== undefined
        ? Number(r.installment_current)
        : undefined,
    installmentTotal:
      r.installment_total !== null && r.installment_total !== undefined
        ? Number(r.installment_total)
        : undefined,
    notes: r.notes ? String(r.notes) : undefined,
  };
}

function mapRowToCategory(r: Record<string, unknown>): CustomCategory {
  return {
    id: String(r.id),
    name: String(r.name),
    kind: r.kind === 'income' ? 'income' : 'expense',
    icon: r.icon ? String(r.icon) : 'tag',
    createdAt: r.created_at
      ? new Date(String(r.created_at)).toISOString()
      : undefined,
  };
}

function scryptAsync(
  password: string,
  salt: string,
  keylen: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

/** Hash assíncrono (não bloqueia o event loop); formato salt:hash inalterado. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)).toString('hex');
  return `${salt}:${derived}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.trim().split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  try {
    const [salt, keyHex] = parts;
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = await scryptAsync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

interface ParsedPgConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  database: string;
}

interface ParsedPgDiagnostic {
  config: ParsedPgConfig | null;
  reason: string | null;
}

function parsePostgresConnectionString(rawUrl: string): ParsedPgDiagnostic {
  let cleaned = rawUrl.trim();
  if (/^(?:SUPABASE_DB_URL|DATABASE_URL|POSTGRES_URL)\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^(?:SUPABASE_DB_URL|DATABASE_URL|POSTGRES_URL)\s*=/i, '').trim();
  }
  if (/^psql\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^psql\s+/i, '').trim();
  }
  cleaned = cleaned.replace(/^["']|["']$/g, '').trim();

  if (!cleaned) {
    return { config: null, reason: 'SUPABASE_DB_URL está vazia.' };
  }

  if (/^https?:\/\//i.test(cleaned)) {
    return {
      config: null,
      reason:
        'A variável SUPABASE_DB_URL está com uma URL https://. Use a Connection String PostgreSQL (postgresql://...) de Supabase → Connect → Session Pooler.',
    };
  }

  const match = cleaned.match(/^postgres(?:ql)?:\/\/(.+)$/i);
  if (!match) {
    return {
      config: null,
      reason:
        'A variável SUPABASE_DB_URL precisa começar com postgresql:// ou postgres://.',
    };
  }

  const rest = match[1];
  const lastAtIdx = rest.lastIndexOf('@');
  if (lastAtIdx === -1) {
    return {
      config: null,
      reason:
        'URI PostgreSQL incompleta (falta usuário, senha ou @host no formato postgresql://usuario:senha@host:5432/postgres).',
    };
  }

  const userInfo = rest.slice(0, lastAtIdx);
  const hostAndDb = rest.slice(lastAtIdx + 1);

  const firstColon = userInfo.indexOf(':');
  const rawUser = firstColon === -1 ? userInfo : userInfo.slice(0, firstColon);
  const rawPass = firstColon === -1 ? '' : userInfo.slice(firstColon + 1);

  const slashIdx = hostAndDb.indexOf('/');
  const hostPort = slashIdx === -1 ? hostAndDb : hostAndDb.slice(0, slashIdx);
  const dbAndQuery = slashIdx === -1 ? 'postgres' : hostAndDb.slice(slashIdx + 1);
  const database = (dbAndQuery.split('?')[0] || 'postgres').trim();

  const portColonIdx = hostPort.lastIndexOf(':');
  const host = (portColonIdx === -1 ? hostPort : hostPort.slice(0, portColonIdx)).trim();
  const port = portColonIdx === -1 ? 5432 : Number(hostPort.slice(portColonIdx + 1)) || 5432;

  if (!host || (!host.includes('.') && host !== 'localhost')) {
    return {
      config: null,
      reason:
        'Host inválido ou placeholder na SUPABASE_DB_URL (copie a URI completa de Connect → Session Pooler no Supabase).',
    };
  }

  const safeDecode = (val: string) => {
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };

  const password = safeDecode(rawPass);
  if (
    password.includes('[YOUR-PASSWORD]') ||
    password.includes('[SUA-SENHA]') ||
    password.includes('<password>')
  ) {
    return {
      config: null,
      reason:
        'A senha na SUPABASE_DB_URL ainda contém o texto de exemplo ([YOUR-PASSWORD]). Substitua pela senha real do banco no Supabase.',
    };
  }

  return {
    config: {
      user: safeDecode(rawUser),
      password,
      host,
      port,
      database,
    },
    reason: null,
  };
}

class LumenDatabase {
  private pool: Pool | null = null;
  private pgReady = false;
  private lastPgError: string | null = null;
  private lastAuthError: string | null = null;
  private supabaseAdmin: SupabaseClient | null = null;
  private supabaseRestReady = false;
  private localCache: LocalDatabaseFile | null = null;
  private userSessions = new Map<string, UserSupabaseSession>();
  private sessionVersions = new Map<string, number>();
  /** Último purge de soft-deleted por usuário (oportunista, sem cron). */
  private lastPurgeByUser = new Map<string, number>();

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

  setUserSupabaseSession(
    userId: string,
    accessToken: string,
    refreshToken: string
  ): void {
    if (!accessToken) return;
    this.userSessions.set(userId, { accessToken, refreshToken });
  }

  clearUserSupabaseSession(userId: string): void {
    this.userSessions.delete(userId);
  }

  hasUserSupabaseSession(userId: string): boolean {
    return this.userSessions.has(userId);
  }

  private async getUserRlsClient(userId: string): Promise<SupabaseClient | null> {
    const sess = this.userSessions.get(userId);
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

  async rekeyLocalUserId(oldId: string, newId: string): Promise<UserProfile | null> {
    if (!oldId || !newId || oldId === newId) {
      return this.findUserById(newId || oldId);
    }

    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const res = await client.query(
          `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at
           FROM public.lumen_users WHERE id = $1 LIMIT 1`,
          [oldId]
        );
        if (res.rows.length > 0) {
          const r = res.rows[0];
          const tempEmail = `migrating-${oldId.replace(/[^a-zA-Z0-9_-]/g, '')}@lumen.invalid`;
          await client.query(
            `UPDATE public.lumen_users SET email = $1 WHERE id = $2`,
            [tempEmail, oldId]
          );
          await client.query(
            `INSERT INTO public.lumen_users
              (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, NOW())
             ON CONFLICT (id) DO UPDATE SET
               email = EXCLUDED.email,
               password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), public.lumen_users.password_hash),
               updated_at = NOW()`,
            [
              newId,
              r.name,
              r.email,
              r.password_hash,
              r.avatar_color ?? '#0F172A',
              r.phone ?? null,
              r.city ?? null,
              r.occupation ?? null,
              r.birth_date ?? null,
              r.monthly_income_cents ?? null,
              r.bio ?? null,
              JSON.stringify(parseCustomFields(r.custom_fields)),
              r.created_at ?? new Date().toISOString(),
            ]
          );
          await client.query(`UPDATE public.lumen_accounts SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
          await client.query(`UPDATE public.lumen_credit_cards SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
          await client.query(`UPDATE public.lumen_transactions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
          await client.query(`UPDATE public.lumen_subscriptions SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
          await client.query(`UPDATE public.lumen_budgets SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
          await client.query(`UPDATE public.lumen_goals SET user_id = $1 WHERE user_id = $2`, [newId, oldId]);
          await client.query(`DELETE FROM public.lumen_users WHERE id = $1`, [oldId]);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    const db = this.loadLocal();
    const existing = db.users[oldId];
    if (existing) {
      const migratedUser: StoredUserRecord = {
        ...existing,
        id: newId,
        updatedAt: new Date().toISOString(),
      };
      db.users[newId] = migratedUser;
      delete db.users[oldId];

      const existingData = db.dataByUser[oldId] ?? createEmptyUserData();
      db.dataByUser[newId] = existingData;
      delete db.dataByUser[oldId];
      this.saveLocal();
    }

    const sess = this.userSessions.get(oldId);
    if (sess) {
      this.userSessions.set(newId, sess);
      this.userSessions.delete(oldId);
    }

    return this.findUserById(newId);
  }

  private async syncAuthProfileForUser(
    profile: UserProfile,
    plainPassword?: string
  ): Promise<boolean> {
    if (this.supabaseAdmin && UUID_REGEX.test(profile.id)) {
      try {
        const { error } = await this.supabaseAdmin.auth.admin.updateUserById(
          profile.id,
          {
            email: profile.email,
            ...(plainPassword ? { password: plainPassword } : {}),
            user_metadata: toUserMetadataPayload(profile),
          }
        );
        if (!error) return true;
      } catch {
        // fallback below
      }
    }

    const sess = this.userSessions.get(profile.id);
    if (sess) {
      const anon = createSupabaseAnonClient();
      if (anon) {
        try {
          const { error: sessErr } = await anon.auth.setSession({
            access_token: sess.accessToken,
            refresh_token: sess.refreshToken || sess.accessToken,
          });
          if (!sessErr) {
            const { data, error } = await anon.auth.updateUser({
              ...(plainPassword ? { password: plainPassword } : {}),
              data: toUserMetadataPayload(profile),
            });
            if (!error && data.user) {
              return true;
            }
          }
        } catch {
          // ignore quietly
        }
      }
    }

    return false;
  }

  private async deleteAuthAdminUser(userId: string): Promise<void> {
    if (!this.supabaseAdmin || !UUID_REGEX.test(userId)) return;
    try {
      await this.supabaseAdmin.auth.admin.deleteUser(userId);
    } catch {
      // ignore if user was not created in Supabase Auth
    }
  }

  private readLocalFileIfExists(): LocalDatabaseFile | null {
    try {
      if (!fs.existsSync(LOCAL_DB_PATH)) return null;
      const raw = fs.readFileSync(LOCAL_DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalDatabaseFile>;
      return {
        users: parsed.users ?? {},
        dataByUser: parsed.dataByUser ?? {},
      };
    } catch {
      return null;
    }
  }

  private async syncUserViaRestClient(
    client: SupabaseClient,
    user: UserProfile,
    data: UserFinancialData,
    passwordHash?: string
  ): Promise<number> {
    const nowIso = new Date().toISOString();
    let synced = 0;

    const { error: userErr } = await client.from('lumen_users').upsert({
      id: user.id,
      name: user.name,
      email: user.email.toLowerCase(),
      ...(passwordHash ? { password_hash: passwordHash } : {}),
      avatar_color: user.avatarColor || '#0F172A',
      phone: user.phone ?? null,
      city: user.city ?? null,
      occupation: user.occupation ?? null,
      birth_date: user.birthDate ?? null,
      monthly_income_cents: user.monthlyIncomeCents ?? null,
      bio: user.bio ?? null,
      custom_fields: user.customFields ?? [],
      created_at: user.createdAt,
      updated_at: nowIso,
    });
    if (userErr) {
      return 0;
    }
    synced += 1;

    if (data.accounts.length > 0) {
      const { error: syncErr_lumen_accounts } = await client.from('lumen_accounts').upsert(
        data.accounts.map((a) => ({
          id: a.id,
          user_id: user.id,
          name: a.name,
          institution: a.institution,
          kind: a.kind,
          initial_balance_cents: a.initialBalanceCents,
          yield_label: a.yieldLabel ?? null,
          updated_at: nowIso,
        }))
      );
      throwIfRestError(syncErr_lumen_accounts, 'Erro ao sincronizar lumen_accounts');
      synced += data.accounts.length;
    }
    if (data.cards.length > 0) {
      const { error: syncErr_lumen_credit_cards } = await client.from('lumen_credit_cards').upsert(
        data.cards.map((c) => ({
          id: c.id,
          user_id: user.id,
          name: c.name,
          issuer: c.issuer,
          last_four: c.lastFour,
          limit_cents: c.limitCents,
          closing_day: c.closingDay,
          due_day: c.dueDay,
          network: c.network,
          updated_at: nowIso,
        }))
      );
      throwIfRestError(syncErr_lumen_credit_cards, 'Erro ao sincronizar lumen_credit_cards');
      synced += data.cards.length;
    }
    if (data.transactions.length > 0) {
      const { error: syncErr_lumen_transactions } = await client.from('lumen_transactions').upsert(
        data.transactions.map((t) => ({
          id: t.id,
          user_id: user.id,
          title: t.title,
          amount_cents: t.amountCents,
          type: t.type,
          category: t.category,
          account_id: t.accountId,
          target_account_id: t.targetAccountId ?? null,
          card_id: t.cardId ?? null,
          date: t.date,
          status: t.status,
          is_recurring: Boolean(t.isRecurring),
          installment_current: t.installmentCurrent ?? null,
          installment_total: t.installmentTotal ?? null,
          notes: t.notes ?? null,
          // Propaga o soft delete: sem isto o sync ressuscitaria o
          // lançamento excluído no Supabase.
          deleted_at: t.deletedAt ?? null,
          updated_at: nowIso,
        }))
      );
      throwIfRestError(syncErr_lumen_transactions, 'Erro ao sincronizar lumen_transactions');
      synced += data.transactions.length;
    }
    if (data.subscriptions.length > 0) {
      const { error: syncErr_lumen_subscriptions } = await client.from('lumen_subscriptions').upsert(
        data.subscriptions.map((s) => ({
          id: s.id,
          user_id: user.id,
          name: s.name,
          category: s.category,
          amount_cents: s.amountCents,
          billing_cycle: s.billingCycle,
          next_billing_date: s.nextBillingDate,
          card_id: s.cardId ?? null,
          account_id: s.accountId ?? null,
          status: s.status,
          updated_at: nowIso,
        }))
      );
      throwIfRestError(syncErr_lumen_subscriptions, 'Erro ao sincronizar lumen_subscriptions');
      synced += data.subscriptions.length;
    }
    if (data.budgets.length > 0) {
      const { error: syncErr_lumen_budgets } = await client.from('lumen_budgets').upsert(
        data.budgets.map((b) => ({
          id: b.id,
          user_id: user.id,
          category: b.category,
          limit_cents: b.limitCents,
          updated_at: nowIso,
        }))
      );
      throwIfRestError(syncErr_lumen_budgets, 'Erro ao sincronizar lumen_budgets');
      synced += data.budgets.length;
    }
    if ((data.categories ?? []).length > 0) {
      const { error: syncErr_lumen_categories } = await client
        .from('lumen_categories')
        .upsert(
          data.categories.map((c) => ({
            id: c.id,
            user_id: user.id,
            name: c.name,
            kind: c.kind,
            icon: c.icon,
            updated_at: nowIso,
          }))
        );
      throwIfRestError(
        syncErr_lumen_categories,
        'Erro ao sincronizar lumen_categories'
      );
      synced += data.categories.length;
    }
    if (data.goals.length > 0) {
      const { error: syncErr_lumen_goals } = await client.from('lumen_goals').upsert(
        data.goals.map((g) => ({
          id: g.id,
          user_id: user.id,
          title: g.title,
          target_cents: g.targetCents,
          current_cents: g.currentCents,
          monthly_target_cents: g.monthlyTargetCents,
          target_date: g.targetDate,
          updated_at: nowIso,
        }))
      );
      throwIfRestError(syncErr_lumen_goals, 'Erro ao sincronizar lumen_goals');
      synced += data.goals.length;
    }

    return synced;
  }

  private async upsertLocalRecordsIntoSupabase(userIds?: string[]): Promise<number> {
    const local = this.readLocalFileIfExists();
    if (!local) return 0;

    const targetIds = userIds ?? Object.keys(local.users);
    let syncedRecords = 0;

    for (const uid of targetIds) {
      const u = local.users[uid];
      if (!u) continue;
      const d = local.dataByUser[uid] ?? createEmptyUserData();

      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `INSERT INTO public.lumen_users
              (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, NOW())
             ON CONFLICT (id) DO UPDATE SET
               name = EXCLUDED.name,
               email = EXCLUDED.email,
               avatar_color = EXCLUDED.avatar_color,
               phone = COALESCE(EXCLUDED.phone, public.lumen_users.phone),
               city = COALESCE(EXCLUDED.city, public.lumen_users.city),
               occupation = COALESCE(EXCLUDED.occupation, public.lumen_users.occupation),
               birth_date = COALESCE(EXCLUDED.birth_date, public.lumen_users.birth_date),
               monthly_income_cents = COALESCE(EXCLUDED.monthly_income_cents, public.lumen_users.monthly_income_cents),
               bio = COALESCE(EXCLUDED.bio, public.lumen_users.bio),
               custom_fields = CASE
                 WHEN jsonb_array_length(EXCLUDED.custom_fields) > 0 THEN EXCLUDED.custom_fields
                 ELSE public.lumen_users.custom_fields
               END,
               updated_at = NOW()`,
            [
              u.id,
              u.name,
              u.email.toLowerCase(),
              u.passwordHash,
              u.avatarColor || '#0F172A',
              u.phone ?? null,
              u.city ?? null,
              u.occupation ?? null,
              u.birthDate ?? null,
              u.monthlyIncomeCents ?? null,
              u.bio ?? null,
              JSON.stringify(u.customFields ?? []),
              u.createdAt,
            ]
          );
          syncedRecords += 1;

          for (const acc of d.accounts) {
            await client.query(
              `INSERT INTO public.lumen_accounts (id, user_id, name, institution, kind, initial_balance_cents, yield_label, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 institution = EXCLUDED.institution,
                 kind = EXCLUDED.kind,
                 initial_balance_cents = EXCLUDED.initial_balance_cents,
                 yield_label = EXCLUDED.yield_label,
                 updated_at = NOW()`,
              [
                acc.id,
                uid,
                acc.name,
                acc.institution,
                acc.kind,
                acc.initialBalanceCents,
                acc.yieldLabel ?? null,
              ]
            );
            syncedRecords += 1;
          }

          for (const card of d.cards) {
            await client.query(
              `INSERT INTO public.lumen_credit_cards (id, user_id, name, issuer, last_four, limit_cents, closing_day, due_day, network, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 issuer = EXCLUDED.issuer,
                 last_four = EXCLUDED.last_four,
                 limit_cents = EXCLUDED.limit_cents,
                 closing_day = EXCLUDED.closing_day,
                 due_day = EXCLUDED.due_day,
                 network = EXCLUDED.network,
                 updated_at = NOW()`,
              [
                card.id,
                uid,
                card.name,
                card.issuer,
                card.lastFour,
                card.limitCents,
                card.closingDay,
                card.dueDay,
                card.network,
              ]
            );
            syncedRecords += 1;
          }

          for (const tx of d.transactions) {
            await client.query(
              `INSERT INTO public.lumen_transactions
                (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, deleted_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 title = EXCLUDED.title,
                 amount_cents = EXCLUDED.amount_cents,
                 type = EXCLUDED.type,
                 category = EXCLUDED.category,
                 account_id = EXCLUDED.account_id,
                 target_account_id = EXCLUDED.target_account_id,
                 card_id = EXCLUDED.card_id,
                 date = EXCLUDED.date,
                 status = EXCLUDED.status,
                 is_recurring = EXCLUDED.is_recurring,
                 installment_current = EXCLUDED.installment_current,
                 installment_total = EXCLUDED.installment_total,
                 notes = EXCLUDED.notes,
                 deleted_at = EXCLUDED.deleted_at,
                 updated_at = NOW()`,
              [
                tx.id,
                uid,
                tx.title,
                tx.amountCents,
                tx.type,
                tx.category,
                tx.accountId,
                tx.targetAccountId ?? null,
                tx.cardId ?? null,
                tx.date,
                tx.status,
                Boolean(tx.isRecurring),
                tx.installmentCurrent ?? null,
                tx.installmentTotal ?? null,
                tx.notes ?? null,
                tx.deletedAt ?? null,
              ]
            );
            syncedRecords += 1;
          }

          for (const sub of d.subscriptions) {
            await client.query(
              `INSERT INTO public.lumen_subscriptions
                (id, user_id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 category = EXCLUDED.category,
                 amount_cents = EXCLUDED.amount_cents,
                 billing_cycle = EXCLUDED.billing_cycle,
                 next_billing_date = EXCLUDED.next_billing_date,
                 card_id = EXCLUDED.card_id,
                 account_id = EXCLUDED.account_id,
                 status = EXCLUDED.status,
                 updated_at = NOW()`,
              [
                sub.id,
                uid,
                sub.name,
                sub.category,
                sub.amountCents,
                sub.billingCycle,
                sub.nextBillingDate,
                sub.cardId ?? null,
                sub.accountId ?? null,
                sub.status,
              ]
            );
            syncedRecords += 1;
          }

          for (const bud of d.budgets) {
            await client.query(
              `INSERT INTO public.lumen_budgets (id, user_id, category, limit_cents, updated_at)
               VALUES ($1, $2, $3, $4, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 category = EXCLUDED.category,
                 limit_cents = EXCLUDED.limit_cents,
                 updated_at = NOW()`,
              [bud.id, uid, bud.category, bud.limitCents]
            );
            syncedRecords += 1;
          }

          for (const goal of d.goals) {
            await client.query(
              `INSERT INTO public.lumen_goals (id, user_id, title, target_cents, current_cents, monthly_target_cents, target_date, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 title = EXCLUDED.title,
                 target_cents = EXCLUDED.target_cents,
                 current_cents = EXCLUDED.current_cents,
                 monthly_target_cents = EXCLUDED.monthly_target_cents,
                 target_date = EXCLUDED.target_date,
                 updated_at = NOW()`,
              [
                goal.id,
                uid,
                goal.title,
                goal.targetCents,
                goal.currentCents,
                goal.monthlyTargetCents,
                goal.targetDate,
              ]
            );
            syncedRecords += 1;
          }

          for (const cat of d.categories ?? []) {
            await client.query(
              `INSERT INTO public.lumen_categories (id, user_id, name, kind, icon, updated_at)
               VALUES ($1, $2, $3, $4, $5, NOW())
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 kind = EXCLUDED.kind,
                 icon = EXCLUDED.icon,
                 updated_at = NOW()`,
              [cat.id, uid, cat.name, cat.kind, cat.icon]
            );
            syncedRecords += 1;
          }

          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      } else if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        syncedRecords += await this.syncUserViaRestClient(
          this.supabaseAdmin,
          toPublicProfile(u),
          d,
          u.passwordHash
        );
      } else {
        const rlsClient = await this.getUserRlsClient(uid);
        if (rlsClient) {
          syncedRecords += await this.syncUserViaRestClient(
            rlsClient,
            toPublicProfile(u),
            d
          );
        }
      }

      await this.syncAuthProfileForUser(toPublicProfile(u));
    }

    return syncedRecords;
  }

  async migrateLocalStoreToSupabase(): Promise<number> {
    if (!this.isSupabaseActive()) return 0;
    return this.upsertLocalRecordsIntoSupabase();
  }

  async syncUserWithRlsIfAvailable(userId: string): Promise<number> {
    if (this.isPostgresActive()) return 0;
    const rlsClient = await this.getUserRlsClient(userId);
    if (!rlsClient) return 0;
    const user = await this.findUserById(userId);
    if (!user) return 0;
    // Raw (inclui soft-deleted) para o sync propagar deleted_at em vez
    // de deixar a cópia do Supabase visível de novo.
    const data = this.getLocalData(userId);
    return this.syncUserViaRestClient(rlsClient, user, data);
  }

  async syncSchema(userId?: string): Promise<SyncResult> {
    if (!this.isSupabaseActive()) {
      await this.init();
    }

    if (this.pool) {
      await ensureSupabaseSchema(this.pool);
      this.pgReady = true;
    }

    const tablesReady = await this.checkSupabaseTablesReady(userId);
    let syncedRecords = 0;
    let supabaseAuthSynced = false;

    if (this.isSupabaseActive() || tablesReady) {
      syncedRecords = await this.upsertLocalRecordsIntoSupabase(
        userId ? [userId] : undefined
      );
    }

    if (userId) {
      const user = await this.findUserById(userId);
      if (user) {
        if (tablesReady && !this.isSupabaseActive()) {
          const rlsSynced = await this.syncUserWithRlsIfAvailable(userId);
          syncedRecords = Math.max(syncedRecords, rlsSynced);
        }
        if (this.isSupabaseActive()) {
          const data = await this.getUserData(userId);
          syncedRecords = Math.max(
            syncedRecords,
            1 +
              data.accounts.length +
              data.cards.length +
              data.transactions.length +
              data.subscriptions.length +
              data.budgets.length +
              data.goals.length +
              (data.categories?.length ?? 0)
          );
        }
        supabaseAuthSynced =
          UUID_REGEX.test(user.id) &&
          ((await this.syncAuthProfileForUser(user)) ||
            this.userSessions.has(user.id) ||
            this.isSupabaseAuthConfigured());
      }
    }

    return {
      provider: this.getProvider(),
      synced: true,
      supabaseAuthConfigured: this.isSupabaseAuthConfigured(),
      supabaseAuthSynced,
      tablesReady,
      tablesCount: 8,
      syncedRecords,
      projectHost: this.getProjectHost(),
      syncedAt: new Date().toISOString(),
    };
  }

  private loadLocal(): LocalDatabaseFile {
    if (this.localCache) return this.localCache;
    if (isProductionRuntime()) {
      // Espelho em memória apenas; nunca ler/gravar arquivo efêmero.
      this.localCache = { users: {}, dataByUser: {} };
      return this.localCache;
    }
    const loaded = this.readLocalFileIfExists();
    if (loaded) {
      this.localCache = loaded;
      return this.localCache;
    }
    this.localCache = { users: {}, dataByUser: {} };
    return this.localCache;
  }

  private saveLocal(): void {
    if (!this.localCache || isProductionRuntime()) return;
    try {
      fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(this.localCache, null, 2), 'utf8');
    } catch (err) {
      logNotice('[Lumen DB] Local cache write skipped:', err);
    }
  }

  /* ---------------- USERS ---------------- */
  async findUserByEmail(email: string): Promise<StoredUserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at
         FROM public.lumen_users WHERE LOWER(BTRIM(email)) = $1 LIMIT 1`,
        [normalized]
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        ...mapRowToProfile(r),
        passwordHash: String(r.password_hash ?? ''),
      };
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_users')
        .select(
          'id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
        )
        .eq('email', normalized)
        .limit(1);
      throwIfRestError(error, 'Erro ao buscar usuário por e-mail');
      if (data && data.length > 0) {
        const r = data[0] as Record<string, unknown>;
        return {
          ...mapRowToProfile(r),
          passwordHash: String(r.password_hash ?? ''),
        };
      }
      return null;
    }

    const db = this.loadLocal();
    const match = Object.values(db.users).find(
      (u) => u.email.toLowerCase() === normalized
    );
    return match
      ? {
          ...match,
          customFields: Array.isArray(match.customFields) ? match.customFields : [],
        }
      : null;
  }

  async findUserById(userId: string): Promise<UserProfile | null> {
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `SELECT id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at
         FROM public.lumen_users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      if (res.rows.length === 0) return null;
      return mapRowToProfile(res.rows[0]);
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_users')
        .select(
          'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
        )
        .eq('id', userId)
        .limit(1);
      throwIfRestError(error, 'Erro ao buscar usuário');
      if (data && data.length > 0) {
        return mapRowToProfile(data[0] as Record<string, unknown>);
      }
      return null;
    }

    const db = this.loadLocal();
    const u = db.users[userId];
    if (!u) return null;
    return toPublicProfile(u);
  }

  async findUserWithHashById(userId: string): Promise<StoredUserRecord | null> {
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `SELECT id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at
         FROM public.lumen_users WHERE id = $1 LIMIT 1`,
        [userId]
      );
      if (res.rows.length === 0) return null;
      const r = res.rows[0];
      return {
        ...mapRowToProfile(r),
        passwordHash: String(r.password_hash ?? ''),
      };
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_users')
        .select(
          'id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
        )
        .eq('id', userId)
        .limit(1);
      throwIfRestError(error, 'Erro ao buscar usuário');
      if (data && data.length > 0) {
        const r = data[0] as Record<string, unknown>;
        return {
          ...mapRowToProfile(r),
          passwordHash: String(r.password_hash ?? ''),
        };
      }
      return null;
    }

    const db = this.loadLocal();
    const u = db.users[userId];
    return u
      ? { ...u, customFields: Array.isArray(u.customFields) ? u.customFields : [] }
      : null;
  }

  async createUser(input: {
    id?: string;
    name: string;
    email: string;
    passwordHash: string;
    phone?: string;
    city?: string;
    occupation?: string;
    birthDate?: string;
    monthlyIncomeCents?: number | null;
    bio?: string;
    customFields?: ProfileCustomField[];
    avatarColor?: string;
  }): Promise<UserProfile> {
    const id = input.id ?? `usr_${crypto.randomUUID()}`;
    const normalizedEmail = input.email.trim().toLowerCase();
    const avatarColor =
      input.avatarColor ||
      AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
    const nowIso = new Date().toISOString();
    const customFields = parseCustomFields(input.customFields ?? []);

    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `INSERT INTO public.lumen_users
          (id, name, email, password_hash, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           email = EXCLUDED.email,
           password_hash = COALESCE(NULLIF(EXCLUDED.password_hash, ''), public.lumen_users.password_hash),
           updated_at = NOW()
         RETURNING id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at`,
        [
          id,
          input.name.trim(),
          normalizedEmail,
          input.passwordHash,
          avatarColor,
          input.phone ?? null,
          input.city ?? null,
          input.occupation ?? null,
          input.birthDate ?? null,
          input.monthlyIncomeCents ?? null,
          input.bio ?? null,
          JSON.stringify(customFields),
        ]
      );
      const profile = mapRowToProfile(res.rows[0]);
      await this.syncAuthProfileForUser(profile);
      return profile;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_users')
        .upsert({
          id,
          name: input.name.trim(),
          email: normalizedEmail,
          password_hash: input.passwordHash,
          avatar_color: avatarColor,
          phone: input.phone ?? null,
          city: input.city ?? null,
          occupation: input.occupation ?? null,
          birth_date: input.birthDate ?? null,
          monthly_income_cents: input.monthlyIncomeCents ?? null,
          bio: input.bio ?? null,
          custom_fields: customFields,
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select(
          'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
        )
        .single();
      if (error || !data) {
        throw new Error(error?.message || 'Erro ao criar usuário no Supabase.');
      }
      const profile = mapRowToProfile(data as Record<string, unknown>);
      await this.syncAuthProfileForUser(profile);
      return profile;
    }

    const db = this.loadLocal();
    const record: StoredUserRecord = {
      id,
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      avatarColor,
      phone: input.phone,
      city: input.city,
      occupation: input.occupation,
      birthDate: input.birthDate,
      monthlyIncomeCents: input.monthlyIncomeCents ?? null,
      bio: input.bio,
      customFields,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.users[id] = record;
    db.dataByUser[id] = createEmptyUserData();
    this.saveLocal();
    const pub = toPublicProfile(record);
    await this.syncUserWithRlsIfAvailable(id).catch(() => {});
    return pub;
  }

  async updateUserProfile(
    userId: string,
    patch: UserProfilePatch
  ): Promise<UserProfile | null> {
    const existing = await this.findUserById(userId);
    if (!existing) return null;

    const nextName =
      patch.name !== undefined && patch.name.trim()
        ? patch.name.trim()
        : existing.name;
    const nextEmail =
      patch.email !== undefined && patch.email.trim()
        ? patch.email.trim().toLowerCase()
        : existing.email;
    const nextColor =
      patch.avatarColor !== undefined && patch.avatarColor.trim()
        ? patch.avatarColor.trim()
        : existing.avatarColor;
    const nextPhone =
      patch.phone === undefined
        ? existing.phone ?? null
        : patch.phone && patch.phone.trim()
        ? patch.phone.trim()
        : null;
    const nextCity =
      patch.city === undefined
        ? existing.city ?? null
        : patch.city && patch.city.trim()
        ? patch.city.trim()
        : null;
    const nextOccupation =
      patch.occupation === undefined
        ? existing.occupation ?? null
        : patch.occupation && patch.occupation.trim()
        ? patch.occupation.trim()
        : null;
    const nextBirthDate =
      patch.birthDate === undefined
        ? existing.birthDate ?? null
        : patch.birthDate && patch.birthDate.trim()
        ? patch.birthDate.trim()
        : null;
    const nextIncome =
      patch.monthlyIncomeCents === undefined
        ? existing.monthlyIncomeCents ?? null
        : patch.monthlyIncomeCents;
    const nextBio =
      patch.bio === undefined
        ? existing.bio ?? null
        : patch.bio && patch.bio.trim()
        ? patch.bio.trim()
        : null;
    const nextCustomFields =
      patch.customFields !== undefined
        ? parseCustomFields(patch.customFields)
        : existing.customFields;

    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `UPDATE public.lumen_users
         SET name = $1,
             email = $2,
             avatar_color = $3,
             phone = $4,
             city = $5,
             occupation = $6,
             birth_date = $7,
             monthly_income_cents = $8,
             bio = $9,
             custom_fields = $10::jsonb,
             updated_at = NOW()
         WHERE id = $11
         RETURNING id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at`,
        [
          nextName,
          nextEmail,
          nextColor,
          nextPhone,
          nextCity,
          nextOccupation,
          nextBirthDate,
          nextIncome,
          nextBio,
          JSON.stringify(nextCustomFields),
          userId,
        ]
      );
      if (res.rows.length === 0) return null;
      const updated = mapRowToProfile(res.rows[0]);
      await this.syncAuthProfileForUser(updated);
      return updated;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const nowIso = new Date().toISOString();
      const { data, error } = await this.supabaseAdmin
        .from('lumen_users')
        .update({
          name: nextName,
          email: nextEmail,
          avatar_color: nextColor,
          phone: nextPhone,
          city: nextCity,
          occupation: nextOccupation,
          birth_date: nextBirthDate,
          monthly_income_cents: nextIncome,
          bio: nextBio,
          custom_fields: nextCustomFields,
          updated_at: nowIso,
        })
        .eq('id', userId)
        .select(
          'id, name, email, avatar_color, phone, city, occupation, birth_date, monthly_income_cents, bio, custom_fields, created_at, updated_at'
        )
        .maybeSingle();
      throwIfRestError(error, 'Erro ao atualizar perfil');
      if (!data) return null;
      const updated = mapRowToProfile(data as Record<string, unknown>);
      await this.syncAuthProfileForUser(updated);
      return updated;
    }

    const db = this.loadLocal();
    const u = db.users[userId];
    if (!u) return null;
    const emailOwner = Object.values(db.users).find(
      (other) => other.id !== userId && other.email.toLowerCase() === nextEmail
    );
    if (emailOwner) {
      throw new DbHttpError(409, 'Este e-mail já está em uso por outra conta.', '23505');
    }
    u.name = nextName;
    u.email = nextEmail;
    u.avatarColor = nextColor;
    u.phone = nextPhone ?? undefined;
    u.city = nextCity ?? undefined;
    u.occupation = nextOccupation ?? undefined;
    u.birthDate = nextBirthDate ?? undefined;
    u.monthlyIncomeCents = nextIncome;
    u.bio = nextBio ?? undefined;
    u.customFields = nextCustomFields;
    u.updatedAt = new Date().toISOString();
    this.saveLocal();
    const pub = toPublicProfile(u);
    await this.syncAuthProfileForUser(pub);
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return pub;
  }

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
   * invalida todos os tokens emitidos antes (logout/troca de senha/e-mail).
   * Persistida em lumen_users.session_version quando a coluna existe;
   * fallback em memória por instância se a coluna ainda não foi criada
   * (ex.: modo REST sem bootstrap de schema).
   */
  async getSessionVersion(userId: string): Promise<number> {
    const memoryVersion = this.sessionVersions.get(userId) ?? 0;
    try {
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
        if (error || !data || data.length === 0) return memoryVersion;
        return Math.max(
          memoryVersion,
          Number((data[0] as Record<string, unknown>).session_version ?? 0)
        );
      }
    } catch {
      return memoryVersion;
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
        await this.supabaseAdmin
          .from('lumen_users')
          .update({ session_version: next, updated_at: new Date().toISOString() })
          .eq('id', userId);
      } else {
        const db = this.loadLocal();
        if (db.users[userId]) {
          db.users[userId].sessionVersion = next;
          this.saveLocal();
        }
      }
    } catch (err) {
      logNotice('[Lumen DB] Session version persist notice:', err);
    }
    return next;
  }

  async deleteUserAccount(userId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM public.lumen_transactions WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_subscriptions WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_budgets WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_goals WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_categories WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_credit_cards WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_accounts WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_users WHERE id = $1`, [userId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      await this.deleteAuthAdminUser(userId);
      this.clearUserSupabaseSession(userId);
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      for (const table of [
        'lumen_transactions',
        'lumen_subscriptions',
        'lumen_budgets',
        'lumen_goals',
        'lumen_categories',
        'lumen_credit_cards',
        'lumen_accounts',
      ]) {
        const { error } = await this.supabaseAdmin
          .from(table)
          .delete()
          .eq('user_id', userId);
        throwIfRestError(error, `Erro ao excluir dados de ${table}`);
      }
      const { error: userDeleteErr } = await this.supabaseAdmin
        .from('lumen_users')
        .delete()
        .eq('id', userId);
      throwIfRestError(userDeleteErr, 'Erro ao excluir usuário');
      await this.deleteAuthAdminUser(userId);
      this.clearUserSupabaseSession(userId);
      return;
    }

    const db = this.loadLocal();
    delete db.users[userId];
    delete db.dataByUser[userId];
    this.clearUserSupabaseSession(userId);
    this.saveLocal();
  }

  /**
   * Dados locais crus do usuário (referência ao armazenamento), incluindo
   * transações soft-deleted. Uso interno das mutações do modo local;
   * quem lê para exibir usa getUserData, que filtra os excluídos.
   */
  private getLocalData(userId: string): UserFinancialData {
    const db = this.loadLocal();
    if (!db.dataByUser[userId]) {
      db.dataByUser[userId] = createEmptyUserData();
      this.saveLocal();
    }
    // Arquivo local antigo pode não ter o campo de categorias.
    if (!Array.isArray(db.dataByUser[userId].categories)) {
      db.dataByUser[userId].categories = [];
    }
    return db.dataByUser[userId];
  }

  /**
   * Purge oportunista: apaga de vez transações soft-deleted além da
   * retenção (30 dias). Chamado ao listar, no máximo 1×/hora por usuário
   * nesta instância — sem cron. Falha de purge nunca quebra a listagem.
   */
  async purgeExpiredDeletedTransactions(userId: string): Promise<number> {
    const now = Date.now();
    const last = this.lastPurgeByUser.get(userId) ?? 0;
    if (now - last < 60 * 60 * 1000) return 0;
    this.lastPurgeByUser.set(userId, now);
    const cutoff = softDeleteCutoffISO(new Date(now));
    try {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `DELETE FROM public.lumen_transactions
           WHERE user_id = $1 AND deleted_at IS NOT NULL AND deleted_at < $2`,
          [userId, cutoff]
        );
        return res.rowCount ?? 0;
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .delete()
          .eq('user_id', userId)
          .not('deleted_at', 'is', null)
          .lt('deleted_at', cutoff)
          .select('id');
        throwIfRestError(error, 'Erro no purge de transações excluídas');
        return data?.length ?? 0;
      }
      const data = this.getLocalData(userId);
      const { transactions, purged } = purgeExpiredInList(data.transactions, cutoff);
      if (purged > 0) {
        data.transactions = transactions;
        this.saveLocal();
      }
      return purged;
    } catch (err) {
      // Ex.: coluna deleted_at ainda não migrada no REST — a listagem
      // segue; o próximo ciclo tenta de novo.
      logError('Purge de transações excluídas falhou:', err);
      return 0;
    }
  }

  /* ---------------- USER FINANCIAL DATA (ISOLATED BY userId) ---------------- */
  async getUserData(userId: string): Promise<UserFinancialData> {
    await this.purgeExpiredDeletedTransactions(userId);
    if (this.isPostgresActive() && this.pool) {
      const [accRes, cardRes, txRes, subRes, budRes, goalRes, catRes] = await Promise.all([
        this.pool.query(
          `SELECT id, name, institution, kind, initial_balance_cents, yield_label
           FROM public.lumen_accounts WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId]
        ),
        this.pool.query(
          `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network
           FROM public.lumen_credit_cards WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId]
        ),
        this.pool.query(
          `SELECT ${TRANSACTION_COLUMNS}
           FROM public.lumen_transactions
           WHERE user_id = $1 AND deleted_at IS NULL
           ORDER BY date DESC, created_at DESC`,
          [userId]
        ),
        this.pool.query(
          `SELECT id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status
           FROM public.lumen_subscriptions WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId]
        ),
        this.pool.query(
          `SELECT id, category, limit_cents
           FROM public.lumen_budgets WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId]
        ),
        this.pool.query(
          `SELECT id, title, target_cents, current_cents, monthly_target_cents, target_date
           FROM public.lumen_goals WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId]
        ),
        this.pool.query(
          `SELECT id, name, kind, icon, created_at
           FROM public.lumen_categories WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId]
        ),
      ]);

      return {
        accounts: accRes.rows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          institution: String(r.institution),
          kind: r.kind,
          initialBalanceCents: Number(r.initial_balance_cents),
          yieldLabel: r.yield_label ? String(r.yield_label) : undefined,
        })),
        cards: cardRes.rows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          issuer: String(r.issuer),
          lastFour: String(r.last_four),
          limitCents: Number(r.limit_cents),
          closingDay: Number(r.closing_day),
          dueDay: Number(r.due_day),
          network: r.network,
        })),
        transactions: txRes.rows.map(mapRowToTransaction),
        subscriptions: subRes.rows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          category: String(r.category),
          amountCents: Number(r.amount_cents),
          billingCycle: r.billing_cycle,
          nextBillingDate: String(r.next_billing_date),
          cardId: r.card_id ? String(r.card_id) : undefined,
          accountId: r.account_id ? String(r.account_id) : undefined,
          status: r.status,
        })),
        budgets: budRes.rows.map((r) => ({
          id: String(r.id),
          category: String(r.category),
          limitCents: Number(r.limit_cents),
        })),
        goals: goalRes.rows.map((r) => ({
          id: String(r.id),
          title: String(r.title),
          targetCents: Number(r.target_cents),
          currentCents: Number(r.current_cents),
          monthlyTargetCents: Number(r.monthly_target_cents),
          targetDate: String(r.target_date),
        })),
        categories: catRes.rows.map(mapRowToCategory),
      };
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const admin = this.supabaseAdmin;
      // Pagina com .range() (PostgREST corta em 1.000 linhas) e propaga
      // erros em vez de devolver listas vazias silenciosamente.
      const fetchAll = async (
        table: string,
        columns: string,
        orderColumn: string,
        ascending: boolean,
        onlyVisibleTransactions = false
      ): Promise<Array<Record<string, unknown>>> => {
        const pageSize = 1000;
        const rows: Array<Record<string, unknown>> = [];
        for (let from = 0; ; from += pageSize) {
          let query = admin
            .from(table)
            .select(columns)
            .eq('user_id', userId);
          if (onlyVisibleTransactions) {
            // Soft delete: excluídos não aparecem em lista/saldo/fatura.
            query = query.is('deleted_at', null);
          }
          const { data, error } = await query
            .order(orderColumn, { ascending })
            .order('id', { ascending: true })
            .range(from, from + pageSize - 1);
          throwIfRestError(error, `Erro ao carregar ${table}`);
          const page = (data ?? []) as unknown as Array<Record<string, unknown>>;
          rows.push(...page);
          if (page.length < pageSize) break;
        }
        return rows;
      };

      // Categorias: tolera a tabela ainda não existir (migração 002
      // pendente) para o restante dos dados continuar carregando.
      const fetchCategories = async (): Promise<
        Array<Record<string, unknown>>
      > => {
        try {
          return await fetchAll(
            'lumen_categories',
            'id, name, kind, icon, created_at',
            'created_at',
            true
          );
        } catch (err) {
          if (
            err instanceof DbHttpError &&
            (err.code === 'PGRST205' || err.code === '42P01')
          ) {
            return [];
          }
          throw err;
        }
      };

      // Transações: só visíveis (deleted_at IS NULL). Se a migração 003
      // ainda não foi aplicada, a coluna não existe e o filtro falha —
      // nesse caso lista sem filtro (nenhum soft-deleted pode existir
      // ainda) em vez de derrubar o carregamento inteiro.
      const fetchTransactions = async (): Promise<
        Array<Record<string, unknown>>
      > => {
        try {
          return await fetchAll(
            'lumen_transactions',
            TRANSACTION_COLUMNS,
            'date',
            false,
            true
          );
        } catch (err) {
          if (
            err instanceof DbHttpError &&
            (err.code === '42703' || err.code === 'PGRST204')
          ) {
            return fetchAll('lumen_transactions', TRANSACTION_COLUMNS, 'date', false);
          }
          throw err;
        }
      };

      const [accRows, cardRows, txRows, subRows, budRows, goalRows, catRows] =
        await Promise.all([
          fetchAll(
            'lumen_accounts',
            'id, name, institution, kind, initial_balance_cents, yield_label',
            'created_at',
            true
          ),
          fetchAll(
            'lumen_credit_cards',
            'id, name, issuer, last_four, limit_cents, closing_day, due_day, network',
            'created_at',
            true
          ),
          fetchTransactions(),
          fetchAll(
            'lumen_subscriptions',
            'id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status',
            'created_at',
            true
          ),
          fetchAll(
            'lumen_budgets',
            'id, category, limit_cents',
            'created_at',
            true
          ),
          fetchAll(
            'lumen_goals',
            'id, title, target_cents, current_cents, monthly_target_cents, target_date',
            'created_at',
            true
          ),
          fetchCategories(),
        ]);

      return {
        accounts: accRows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          institution: String(r.institution),
          kind: r.kind as Account['kind'],
          initialBalanceCents: Number(r.initial_balance_cents),
          yieldLabel: r.yield_label ? String(r.yield_label) : undefined,
        })),
        cards: cardRows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          issuer: String(r.issuer),
          lastFour: String(r.last_four),
          limitCents: Number(r.limit_cents),
          closingDay: Number(r.closing_day),
          dueDay: Number(r.due_day),
          network: r.network as CreditCard['network'],
        })),
        transactions: txRows.map(mapRowToTransaction),
        subscriptions: subRows.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          category: String(r.category),
          amountCents: Number(r.amount_cents),
          billingCycle: r.billing_cycle as Subscription['billingCycle'],
          nextBillingDate: String(r.next_billing_date),
          cardId: r.card_id ? String(r.card_id) : undefined,
          accountId: r.account_id ? String(r.account_id) : undefined,
          status: r.status as Subscription['status'],
        })),
        budgets: budRows.map((r) => ({
          id: String(r.id),
          category: String(r.category),
          limitCents: Number(r.limit_cents),
        })),
        goals: goalRows.map((r) => ({
          id: String(r.id),
          title: String(r.title),
          targetCents: Number(r.target_cents),
          currentCents: Number(r.current_cents),
          monthlyTargetCents: Number(r.monthly_target_cents),
          targetDate: String(r.target_date),
        })),
        categories: catRows.map(mapRowToCategory),
      };
    }

    // Local: devolve cópia sem os soft-deleted (o armazenamento cru,
    // com deletedAt, fica em getLocalData para as mutações internas).
    const raw = this.getLocalData(userId);
    return { ...raw, transactions: visibleTransactions(raw.transactions) };
  }

  /* ---------------- ACCOUNTS ---------------- */
  async upsertAccount(
    userId: string,
    account: Account,
    isEdit: boolean
  ): Promise<Account> {
    if (this.isPostgresActive() && this.pool) {
      if (isEdit) {
        const res = await this.pool.query(
          `UPDATE public.lumen_accounts
           SET name = $1, institution = $2, kind = $3, initial_balance_cents = $4, yield_label = $5, updated_at = NOW()
           WHERE id = $6 AND user_id = $7`,
          [
            account.name,
            account.institution,
            account.kind,
            account.initialBalanceCents,
            account.yieldLabel ?? null,
            account.id,
            userId,
          ]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Conta não encontrada.');
        }
      } else {
        await this.pool.query(
          `INSERT INTO public.lumen_accounts (id, user_id, name, institution, kind, initial_balance_cents, yield_label, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            account.id,
            userId,
            account.name,
            account.institution,
            account.kind,
            account.initialBalanceCents,
            account.yieldLabel ?? null,
          ]
        );
      }
      return account;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const payload = {
        id: account.id,
        user_id: userId,
        name: account.name,
        institution: account.institution,
        kind: account.kind,
        initial_balance_cents: account.initialBalanceCents,
        yield_label: account.yieldLabel ?? null,
        updated_at: new Date().toISOString(),
      };
      if (isEdit) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_accounts')
          .update(payload)
          .eq('id', account.id)
          .eq('user_id', userId)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar conta');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Conta não encontrada.');
        }
      } else {
        const { error } = await this.supabaseAdmin
          .from('lumen_accounts')
          .insert(payload);
        throwIfRestError(error, 'Erro ao criar conta');
      }
      return account;
    }

    const data = this.getLocalData(userId);
    if (isEdit) {
      if (!data.accounts.some((a) => a.id === account.id)) {
        throw new DbHttpError(404, 'Conta não encontrada.');
      }
      data.accounts = data.accounts.map((a) => (a.id === account.id ? account : a));
    } else {
      data.accounts.push(account);
    }
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return account;
  }

  // Excluir conta apaga de vez os lançamentos vinculados (inclusive
  // soft-deleted): sem a conta, restaurar não faria sentido.
  async deleteAccount(userId: string, accountId: string): Promise<void> {
    assertSafeId(accountId, 'Conta');
    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `DELETE FROM public.lumen_transactions WHERE user_id = $1 AND (account_id = $2 OR target_account_id = $2)`,
          [userId, accountId]
        );
        await client.query(
          `UPDATE public.lumen_subscriptions SET account_id = NULL, updated_at = NOW() WHERE user_id = $1 AND account_id = $2`,
          [userId, accountId]
        );
        await client.query(
          `DELETE FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
          [accountId, userId]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      // Sem transação no PostgREST: ordem segura + erro propagado em cada passo.
      const txDelete = await this.supabaseAdmin
        .from('lumen_transactions')
        .delete()
        .eq('user_id', userId)
        .or(`account_id.eq.${accountId},target_account_id.eq.${accountId}`);
      throwIfRestError(txDelete.error, 'Erro ao excluir transações da conta');
      const subUpdate = await this.supabaseAdmin
        .from('lumen_subscriptions')
        .update({ account_id: null, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('account_id', accountId);
      throwIfRestError(subUpdate.error, 'Erro ao desvincular assinaturas');
      const accDelete = await this.supabaseAdmin
        .from('lumen_accounts')
        .delete()
        .eq('id', accountId)
        .eq('user_id', userId);
      throwIfRestError(accDelete.error, 'Erro ao excluir conta');
      return;
    }

    const data = this.getLocalData(userId);
    data.accounts = data.accounts.filter((a) => a.id !== accountId);
    data.transactions = data.transactions.filter(
      (t) => t.accountId !== accountId && t.targetAccountId !== accountId
    );
    data.subscriptions = data.subscriptions.map((s) =>
      s.accountId === accountId ? { ...s, accountId: undefined } : s
    );
    this.saveLocal();

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      await rls.from('lumen_accounts').delete().eq('id', accountId).eq('user_id', userId);
    }
  }

  /* ---------------- CARDS ---------------- */
  async upsertCard(
    userId: string,
    card: CreditCard,
    isEdit: boolean
  ): Promise<CreditCard> {
    if (this.isPostgresActive() && this.pool) {
      if (isEdit) {
        const res = await this.pool.query(
          `UPDATE public.lumen_credit_cards
           SET name = $1, issuer = $2, last_four = $3, limit_cents = $4, closing_day = $5, due_day = $6, network = $7, updated_at = NOW()
           WHERE id = $8 AND user_id = $9`,
          [
            card.name,
            card.issuer,
            card.lastFour,
            card.limitCents,
            card.closingDay,
            card.dueDay,
            card.network,
            card.id,
            userId,
          ]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
      } else {
        await this.pool.query(
          `INSERT INTO public.lumen_credit_cards (id, user_id, name, issuer, last_four, limit_cents, closing_day, due_day, network, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
          [
            card.id,
            userId,
            card.name,
            card.issuer,
            card.lastFour,
            card.limitCents,
            card.closingDay,
            card.dueDay,
            card.network,
          ]
        );
      }
      return card;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const payload = {
        id: card.id,
        user_id: userId,
        name: card.name,
        issuer: card.issuer,
        last_four: card.lastFour,
        limit_cents: card.limitCents,
        closing_day: card.closingDay,
        due_day: card.dueDay,
        network: card.network,
        updated_at: new Date().toISOString(),
      };
      if (isEdit) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_credit_cards')
          .update(payload)
          .eq('id', card.id)
          .eq('user_id', userId)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar cartão');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
      } else {
        const { error } = await this.supabaseAdmin
          .from('lumen_credit_cards')
          .insert(payload);
        throwIfRestError(error, 'Erro ao criar cartão');
      }
      return card;
    }

    const data = this.getLocalData(userId);
    if (isEdit) {
      if (!data.cards.some((c) => c.id === card.id)) {
        throw new DbHttpError(404, 'Cartão não encontrado.');
      }
      data.cards = data.cards.map((c) => (c.id === card.id ? card : c));
    } else {
      data.cards.push(card);
    }
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return card;
  }

  // Idem conta: excluir cartão apaga de vez os lançamentos dele,
  // inclusive soft-deleted.
  async deleteCard(userId: string, cardId: string): Promise<void> {
    assertSafeId(cardId, 'Cartão');
    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `DELETE FROM public.lumen_transactions WHERE user_id = $1 AND card_id = $2`,
          [userId, cardId]
        );
        await client.query(
          `UPDATE public.lumen_subscriptions SET card_id = NULL, updated_at = NOW() WHERE user_id = $1 AND card_id = $2`,
          [userId, cardId]
        );
        await client.query(
          `DELETE FROM public.lumen_credit_cards WHERE id = $1 AND user_id = $2`,
          [cardId, userId]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const txDelete = await this.supabaseAdmin
        .from('lumen_transactions')
        .delete()
        .eq('user_id', userId)
        .eq('card_id', cardId);
      throwIfRestError(txDelete.error, 'Erro ao excluir transações do cartão');
      const subUpdate = await this.supabaseAdmin
        .from('lumen_subscriptions')
        .update({ card_id: null, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('card_id', cardId);
      throwIfRestError(subUpdate.error, 'Erro ao desvincular assinaturas');
      const cardDelete = await this.supabaseAdmin
        .from('lumen_credit_cards')
        .delete()
        .eq('id', cardId)
        .eq('user_id', userId);
      throwIfRestError(cardDelete.error, 'Erro ao excluir cartão');
      return;
    }

    const data = this.getLocalData(userId);
    data.cards = data.cards.filter((c) => c.id !== cardId);
    data.transactions = data.transactions.filter((t) => t.cardId !== cardId);
    data.subscriptions = data.subscriptions.map((s) =>
      s.cardId === cardId ? { ...s, cardId: undefined } : s
    );
    this.saveLocal();

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      await rls.from('lumen_credit_cards').delete().eq('id', cardId).eq('user_id', userId);
    }
  }

  /**
   * Paga a fatura de forma idempotente: só transiciona despesas pending
   * com data até hoje (parcelas futuras ficam de fora) e só insere o
   * pagamento se houve transição — clique duplo não paga duas vezes.
   */
  async payCardInvoice(
    userId: string,
    cardId: string,
    accountId: string,
    todayISO: string
  ): Promise<Transaction> {
    assertSafeId(cardId, 'Cartão');
    assertSafeId(accountId, 'Conta');
    const buildPayment = (card: CreditCard, amountCents: number): Transaction => ({
      id: `tx_${crypto.randomUUID()}`,
      title: `Pagamento Fatura ${card.issuer} ${card.name}`,
      amountCents,
      type: 'expense',
      category: 'Cartão de Crédito',
      accountId,
      date: todayISO,
      status: 'paid',
    });

    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const cardRes = await client.query(
          `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network
           FROM public.lumen_credit_cards WHERE id = $1 AND user_id = $2 FOR UPDATE`,
          [cardId, userId]
        );
        if (cardRes.rows.length === 0) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
        const accRes = await client.query(
          `SELECT id FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
          [accountId, userId]
        );
        if (accRes.rows.length === 0) {
          throw new DbHttpError(404, 'Conta pagadora não encontrada.');
        }
        const transitioned = await client.query(
          `UPDATE public.lumen_transactions
           SET status = 'paid', updated_at = NOW()
           WHERE user_id = $1 AND card_id = $2 AND type = 'expense'
             AND status = 'pending' AND date <= $3 AND deleted_at IS NULL
           RETURNING amount_cents`,
          [userId, cardId, todayISO]
        );
        if (transitioned.rows.length === 0) {
          throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
        }
        const openAmount = transitioned.rows.reduce(
          (sum, r) => sum + Number(r.amount_cents),
          0
        );
        const r = cardRes.rows[0];
        const paymentTx = buildPayment(
          {
            id: String(r.id),
            name: String(r.name),
            issuer: String(r.issuer),
            lastFour: String(r.last_four),
            limitCents: Number(r.limit_cents),
            closingDay: Number(r.closing_day),
            dueDay: Number(r.due_day),
            network: r.network,
          },
          openAmount
        );
        await client.query(
          `INSERT INTO public.lumen_transactions (id, user_id, title, amount_cents, type, category, account_id, date, status, is_recurring, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, NOW())`,
          [
            paymentTx.id,
            userId,
            paymentTx.title,
            paymentTx.amountCents,
            paymentTx.type,
            paymentTx.category,
            paymentTx.accountId,
            paymentTx.date,
            paymentTx.status,
          ]
        );
        await client.query('COMMIT');
        return paymentTx;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const admin = this.supabaseAdmin;
      const cardRes = await admin
        .from('lumen_credit_cards')
        .select('id, name, issuer, last_four, limit_cents, closing_day, due_day, network')
        .eq('id', cardId)
        .eq('user_id', userId)
        .limit(1);
      throwIfRestError(cardRes.error, 'Erro ao buscar cartão');
      if (!cardRes.data || cardRes.data.length === 0) {
        throw new DbHttpError(404, 'Cartão não encontrado.');
      }
      const accRes = await admin
        .from('lumen_accounts')
        .select('id')
        .eq('id', accountId)
        .eq('user_id', userId)
        .limit(1);
      throwIfRestError(accRes.error, 'Erro ao buscar conta pagadora');
      if (!accRes.data || accRes.data.length === 0) {
        throw new DbHttpError(404, 'Conta pagadora não encontrada.');
      }
      const nowIso = new Date().toISOString();
      // Transição condicional pending->paid: só as linhas retornadas
      // foram pagas por ESTA requisição (idempotência sem transação).
      const transitioned = await admin
        .from('lumen_transactions')
        .update({ status: 'paid', updated_at: nowIso })
        .eq('user_id', userId)
        .eq('card_id', cardId)
        .eq('type', 'expense')
        .eq('status', 'pending')
        .is('deleted_at', null)
        .lte('date', todayISO)
        .select('id, amount_cents');
      throwIfRestError(transitioned.error, 'Erro ao baixar fatura');
      if (!transitioned.data || transitioned.data.length === 0) {
        throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
      }
      const openAmount = transitioned.data.reduce(
        (sum, r) => sum + Number(r.amount_cents),
        0
      );
      const r = cardRes.data[0] as Record<string, unknown>;
      const paymentTx = buildPayment(
        {
          id: String(r.id),
          name: String(r.name),
          issuer: String(r.issuer),
          lastFour: String(r.last_four),
          limitCents: Number(r.limit_cents),
          closingDay: Number(r.closing_day),
          dueDay: Number(r.due_day),
          network: r.network as CreditCard['network'],
        },
        openAmount
      );
      const insertRes = await admin.from('lumen_transactions').insert({
        id: paymentTx.id,
        user_id: userId,
        title: paymentTx.title,
        amount_cents: paymentTx.amountCents,
        type: paymentTx.type,
        category: paymentTx.category,
        account_id: paymentTx.accountId,
        date: paymentTx.date,
        status: paymentTx.status,
        is_recurring: false,
        updated_at: nowIso,
      });
      if (insertRes.error) {
        // Compensação: devolve as linhas baixadas para pending.
        await admin
          .from('lumen_transactions')
          .update({ status: 'pending', updated_at: new Date().toISOString() })
          .in(
            'id',
            transitioned.data.map((row) => String(row.id))
          )
          .eq('user_id', userId);
        throwIfRestError(insertRes.error, 'Erro ao registrar pagamento da fatura');
      }
      return paymentTx;
    }

    const data = this.getLocalData(userId);
    const card = data.cards.find((c) => c.id === cardId);
    if (!card) throw new DbHttpError(404, 'Cartão não encontrado.');
    if (!data.accounts.some((a) => a.id === accountId)) {
      throw new DbHttpError(404, 'Conta pagadora não encontrada.');
    }
    const due = data.transactions.filter(
      (t) =>
        !t.deletedAt &&
        t.cardId === cardId &&
        t.type === 'expense' &&
        t.status === 'pending' &&
        t.date <= todayISO
    );
    if (due.length === 0) {
      throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
    }
    const dueIds = new Set(due.map((t) => t.id));
    const paymentTx = buildPayment(
      card,
      due.reduce((sum, t) => sum + t.amountCents, 0)
    );
    data.transactions = [
      paymentTx,
      ...data.transactions.map((t) =>
        dueIds.has(t.id) ? { ...t, status: 'paid' as const } : t
      ),
    ];
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return paymentTx;
  }

  /* ---------------- TRANSACTIONS ---------------- */
  private transactionPayload(userId: string, tx: Transaction) {
    return {
      id: tx.id,
      user_id: userId,
      title: tx.title,
      amount_cents: tx.amountCents,
      type: tx.type,
      category: tx.category,
      account_id: tx.accountId,
      target_account_id: tx.targetAccountId ?? null,
      card_id: tx.cardId ?? null,
      date: tx.date,
      status: tx.status,
      is_recurring: Boolean(tx.isRecurring),
      installment_current: tx.installmentCurrent ?? null,
      installment_total: tx.installmentTotal ?? null,
      notes: tx.notes ?? null,
      updated_at: new Date().toISOString(),
    };
  }

  async upsertTransaction(
    userId: string,
    tx: Transaction,
    isEdit: boolean
  ): Promise<Transaction> {
    if (this.isPostgresActive() && this.pool) {
      if (isEdit) {
        const res = await this.pool.query(
          `UPDATE public.lumen_transactions
           SET title = $1, amount_cents = $2, type = $3, category = $4, account_id = $5,
               target_account_id = $6, card_id = $7, date = $8, status = $9,
               is_recurring = $10, installment_current = $11, installment_total = $12, notes = $13, updated_at = NOW()
           WHERE id = $14 AND user_id = $15 AND deleted_at IS NULL`,
          [
            tx.title,
            tx.amountCents,
            tx.type,
            tx.category,
            tx.accountId,
            tx.targetAccountId ?? null,
            tx.cardId ?? null,
            tx.date,
            tx.status,
            Boolean(tx.isRecurring),
            tx.installmentCurrent ?? null,
            tx.installmentTotal ?? null,
            tx.notes ?? null,
            tx.id,
            userId,
          ]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
      } else {
        await this.pool.query(
          `INSERT INTO public.lumen_transactions
           (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())`,
          [
            tx.id,
            userId,
            tx.title,
            tx.amountCents,
            tx.type,
            tx.category,
            tx.accountId,
            tx.targetAccountId ?? null,
            tx.cardId ?? null,
            tx.date,
            tx.status,
            Boolean(tx.isRecurring),
            tx.installmentCurrent ?? null,
            tx.installmentTotal ?? null,
            tx.notes ?? null,
          ]
        );
      }
      return tx;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const payload = this.transactionPayload(userId, tx);
      if (isEdit) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .update(payload)
          .eq('id', tx.id)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar transação');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
      } else {
        const { error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .insert(payload);
        throwIfRestError(error, 'Erro ao criar transação');
      }
      return tx;
    }

    const data = this.getLocalData(userId);
    if (isEdit) {
      if (!data.transactions.some((t) => t.id === tx.id && !t.deletedAt)) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      data.transactions = data.transactions.map((t) => (t.id === tx.id ? tx : t));
    } else {
      data.transactions.unshift(tx);
    }
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return tx;
  }

  /** Inserção em lote atômica (transação no PG, insert único no REST). */
  async insertTransactionsBulk(
    userId: string,
    txs: Transaction[]
  ): Promise<Transaction[]> {
    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        for (const tx of txs) {
          await client.query(
            `INSERT INTO public.lumen_transactions
             (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())`,
            [
              tx.id,
              userId,
              tx.title,
              tx.amountCents,
              tx.type,
              tx.category,
              tx.accountId,
              tx.targetAccountId ?? null,
              tx.cardId ?? null,
              tx.date,
              tx.status,
              Boolean(tx.isRecurring),
              tx.installmentCurrent ?? null,
              tx.installmentTotal ?? null,
              tx.notes ?? null,
            ]
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return txs;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { error } = await this.supabaseAdmin
        .from('lumen_transactions')
        .insert(txs.map((tx) => this.transactionPayload(userId, tx)));
      throwIfRestError(error, 'Erro ao importar lançamentos');
      return txs;
    }

    const data = this.getLocalData(userId);
    data.transactions = [...txs, ...data.transactions];
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return txs;
  }

  async toggleTransactionStatus(userId: string, txId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `UPDATE public.lumen_transactions
         SET status = CASE WHEN status = 'paid' THEN 'pending' ELSE 'paid' END, updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [txId, userId]
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_transactions')
        .select('status')
        .eq('id', txId)
        .eq('user_id', userId)
        .is('deleted_at', null)
        .limit(1);
      throwIfRestError(error, 'Erro ao buscar transação');
      if (!data || data.length === 0) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      const nextStatus = data[0].status === 'paid' ? 'pending' : 'paid';
      const updateRes = await this.supabaseAdmin
        .from('lumen_transactions')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', txId)
        .eq('user_id', userId)
        .is('deleted_at', null)
        .eq('status', data[0].status)
        .select('id');
      throwIfRestError(updateRes.error, 'Erro ao alternar status da transação');
      return;
    }

    const data = this.getLocalData(userId);
    if (!data.transactions.some((t) => t.id === txId && !t.deletedAt)) {
      throw new DbHttpError(404, 'Transação não encontrada.');
    }
    data.transactions = data.transactions.map((t) =>
      t.id === txId
        ? { ...t, status: t.status === 'paid' ? 'pending' : 'paid' }
        : t
    );
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
  }

  /**
   * Soft delete: marca deleted_at em vez de apagar, para o Desfazer
   * restaurar o mesmo id. Idempotente — excluir de novo mantém o
   * deleted_at original (não estende a retenção) e id inexistente ou de
   * outro dono é no-op silencioso, como o DELETE antigo. O purge apaga
   * de vez após 30 dias; limpar dados/excluir conta ou cartão apaga de
   * verdade na hora, inclusive soft-deleted.
   */
  async deleteTransaction(userId: string, txId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      await this.pool.query(
        `UPDATE public.lumen_transactions
         SET deleted_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
        [txId, userId]
      );
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const nowIso = new Date().toISOString();
      const { error } = await this.supabaseAdmin
        .from('lumen_transactions')
        .update({ deleted_at: nowIso, updated_at: nowIso })
        .eq('id', txId)
        .eq('user_id', userId)
        .is('deleted_at', null);
      throwIfRestError(error, 'Erro ao excluir transação');
      return;
    }

    const data = this.getLocalData(userId);
    const { transactions, changed } = softDeleteInList(data.transactions, txId);
    if (changed) {
      data.transactions = transactions;
      this.saveLocal();
    }

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      const nowIso = new Date().toISOString();
      await rls
        .from('lumen_transactions')
        .update({ deleted_at: nowIso, updated_at: nowIso })
        .eq('id', txId)
        .eq('user_id', userId)
        .is('deleted_at', null);
    }
  }

  /**
   * Desfaz o soft delete limpando deleted_at — mesmo id, mesmos
   * vínculos. Só o dono restaura: id inexistente ou de outro usuário
   * responde 404. Restaurar algo já visível é idempotente (devolve a
   * transação como está).
   */
  async restoreTransaction(userId: string, txId: string): Promise<Transaction> {
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `UPDATE public.lumen_transactions
         SET deleted_at = NULL, updated_at = NOW()
         WHERE id = $1 AND user_id = $2
         RETURNING ${TRANSACTION_COLUMNS}`,
        [txId, userId]
      );
      if (res.rows.length === 0) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      return mapRowToTransaction(res.rows[0]);
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_transactions')
        .update({ deleted_at: null, updated_at: new Date().toISOString() })
        .eq('id', txId)
        .eq('user_id', userId)
        .select(TRANSACTION_COLUMNS);
      throwIfRestError(error, 'Erro ao restaurar transação');
      if (!data || data.length === 0) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      return mapRowToTransaction(data[0] as Record<string, unknown>);
    }

    const data = this.getLocalData(userId);
    const { transactions, restored } = restoreInList(data.transactions, txId);
    if (!restored) {
      throw new DbHttpError(404, 'Transação não encontrada.');
    }
    data.transactions = transactions;
    this.saveLocal();

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      await rls
        .from('lumen_transactions')
        .update({ deleted_at: null, updated_at: new Date().toISOString() })
        .eq('id', txId)
        .eq('user_id', userId);
    }
    return restored;
  }

  /* ---------------- SUBSCRIPTIONS ---------------- */
  async upsertSubscription(
    userId: string,
    sub: Subscription,
    isEdit: boolean
  ): Promise<Subscription> {
    if (this.isPostgresActive() && this.pool) {
      if (isEdit) {
        const res = await this.pool.query(
          `UPDATE public.lumen_subscriptions
           SET name = $1, category = $2, amount_cents = $3, billing_cycle = $4,
               next_billing_date = $5, card_id = $6, account_id = $7, status = $8, updated_at = NOW()
           WHERE id = $9 AND user_id = $10`,
          [
            sub.name,
            sub.category,
            sub.amountCents,
            sub.billingCycle,
            sub.nextBillingDate,
            sub.cardId ?? null,
            sub.accountId ?? null,
            sub.status,
            sub.id,
            userId,
          ]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Assinatura não encontrada.');
        }
      } else {
        await this.pool.query(
          `INSERT INTO public.lumen_subscriptions
           (id, user_id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
          [
            sub.id,
            userId,
            sub.name,
            sub.category,
            sub.amountCents,
            sub.billingCycle,
            sub.nextBillingDate,
            sub.cardId ?? null,
            sub.accountId ?? null,
            sub.status,
          ]
        );
      }
      return sub;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const payload = {
        id: sub.id,
        user_id: userId,
        name: sub.name,
        category: sub.category,
        amount_cents: sub.amountCents,
        billing_cycle: sub.billingCycle,
        next_billing_date: sub.nextBillingDate,
        card_id: sub.cardId ?? null,
        account_id: sub.accountId ?? null,
        status: sub.status,
        updated_at: new Date().toISOString(),
      };
      if (isEdit) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .update(payload)
          .eq('id', sub.id)
          .eq('user_id', userId)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar assinatura');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Assinatura não encontrada.');
        }
      } else {
        const { error } = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .insert(payload);
        throwIfRestError(error, 'Erro ao criar assinatura');
      }
      return sub;
    }

    const data = this.getLocalData(userId);
    if (isEdit) {
      if (!data.subscriptions.some((s) => s.id === sub.id)) {
        throw new DbHttpError(404, 'Assinatura não encontrada.');
      }
      data.subscriptions = data.subscriptions.map((s) => (s.id === sub.id ? sub : s));
    } else {
      data.subscriptions.push(sub);
    }
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return sub;
  }

  async toggleSubscriptionStatus(userId: string, subId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `UPDATE public.lumen_subscriptions
         SET status = CASE WHEN status = 'active' THEN 'canceled' ELSE 'active' END, updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [subId, userId]
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new DbHttpError(404, 'Assinatura não encontrada.');
      }
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_subscriptions')
        .select('status')
        .eq('id', subId)
        .eq('user_id', userId)
        .limit(1);
      throwIfRestError(error, 'Erro ao buscar assinatura');
      if (!data || data.length === 0) {
        throw new DbHttpError(404, 'Assinatura não encontrada.');
      }
      const nextStatus = data[0].status === 'active' ? 'canceled' : 'active';
      const updateRes = await this.supabaseAdmin
        .from('lumen_subscriptions')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', subId)
        .eq('user_id', userId)
        .eq('status', data[0].status)
        .select('id');
      throwIfRestError(updateRes.error, 'Erro ao alternar status da assinatura');
      return;
    }

    const data = this.getLocalData(userId);
    if (!data.subscriptions.some((s) => s.id === subId)) {
      throw new DbHttpError(404, 'Assinatura não encontrada.');
    }
    data.subscriptions = data.subscriptions.map((s) =>
      s.id === subId
        ? { ...s, status: s.status === 'active' ? 'canceled' : 'active' }
        : s
    );
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
  }

  async deleteSubscription(userId: string, subId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      await this.pool.query(
        `DELETE FROM public.lumen_subscriptions WHERE id = $1 AND user_id = $2`,
        [subId, userId]
      );
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { error } = await this.supabaseAdmin
        .from('lumen_subscriptions')
        .delete()
        .eq('id', subId)
        .eq('user_id', userId);
      throwIfRestError(error, 'Erro ao excluir assinatura');
      return;
    }

    const data = this.getLocalData(userId);
    data.subscriptions = data.subscriptions.filter((s) => s.id !== subId);
    this.saveLocal();

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      await rls.from('lumen_subscriptions').delete().eq('id', subId).eq('user_id', userId);
    }
  }

  /* ---------------- BUDGETS ---------------- */
  async upsertBudget(
    userId: string,
    budget: Budget,
    isEdit: boolean
  ): Promise<Budget> {
    if (this.isPostgresActive() && this.pool) {
      if (isEdit) {
        const res = await this.pool.query(
          `UPDATE public.lumen_budgets SET category = $1, limit_cents = $2, updated_at = NOW() WHERE id = $3 AND user_id = $4`,
          [budget.category, budget.limitCents, budget.id, userId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Planejamento não encontrado.');
        }
      } else {
        await this.pool.query(
          `INSERT INTO public.lumen_budgets (id, user_id, category, limit_cents, updated_at) VALUES ($1, $2, $3, $4, NOW())`,
          [budget.id, userId, budget.category, budget.limitCents]
        );
      }
      return budget;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const payload = {
        id: budget.id,
        user_id: userId,
        category: budget.category,
        limit_cents: budget.limitCents,
        updated_at: new Date().toISOString(),
      };
      if (isEdit) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_budgets')
          .update(payload)
          .eq('id', budget.id)
          .eq('user_id', userId)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar planejamento');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Planejamento não encontrado.');
        }
      } else {
        const { error } = await this.supabaseAdmin
          .from('lumen_budgets')
          .insert(payload);
        throwIfRestError(error, 'Erro ao criar planejamento');
      }
      return budget;
    }

    const data = this.getLocalData(userId);
    if (isEdit) {
      if (!data.budgets.some((b) => b.id === budget.id)) {
        throw new DbHttpError(404, 'Planejamento não encontrado.');
      }
      data.budgets = data.budgets.map((b) => (b.id === budget.id ? budget : b));
    } else {
      data.budgets.push(budget);
    }
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return budget;
  }

  async deleteBudget(userId: string, budgetId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      await this.pool.query(
        `DELETE FROM public.lumen_budgets WHERE id = $1 AND user_id = $2`,
        [budgetId, userId]
      );
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { error } = await this.supabaseAdmin
        .from('lumen_budgets')
        .delete()
        .eq('id', budgetId)
        .eq('user_id', userId);
      throwIfRestError(error, 'Erro ao excluir planejamento');
      return;
    }

    const data = this.getLocalData(userId);
    data.budgets = data.budgets.filter((b) => b.id !== budgetId);
    this.saveLocal();

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      await rls.from('lumen_budgets').delete().eq('id', budgetId).eq('user_id', userId);
    }
  }

  /* ---------------- GOALS ---------------- */
  async upsertGoal(userId: string, goal: Goal, isEdit: boolean): Promise<Goal> {
    if (this.isPostgresActive() && this.pool) {
      if (isEdit) {
        const res = await this.pool.query(
          `UPDATE public.lumen_goals
           SET title = $1, target_cents = $2, current_cents = $3, monthly_target_cents = $4, target_date = $5, updated_at = NOW()
           WHERE id = $6 AND user_id = $7`,
          [
            goal.title,
            goal.targetCents,
            goal.currentCents,
            goal.monthlyTargetCents,
            goal.targetDate,
            goal.id,
            userId,
          ]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Meta não encontrada.');
        }
      } else {
        await this.pool.query(
          `INSERT INTO public.lumen_goals (id, user_id, title, target_cents, current_cents, monthly_target_cents, target_date, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            goal.id,
            userId,
            goal.title,
            goal.targetCents,
            goal.currentCents,
            goal.monthlyTargetCents,
            goal.targetDate,
          ]
        );
      }
      return goal;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const payload = {
        id: goal.id,
        user_id: userId,
        title: goal.title,
        target_cents: goal.targetCents,
        current_cents: goal.currentCents,
        monthly_target_cents: goal.monthlyTargetCents,
        target_date: goal.targetDate,
        updated_at: new Date().toISOString(),
      };
      if (isEdit) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_goals')
          .update(payload)
          .eq('id', goal.id)
          .eq('user_id', userId)
          .select('id');
        throwIfRestError(error, 'Erro ao atualizar meta');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Meta não encontrada.');
        }
      } else {
        const { error } = await this.supabaseAdmin
          .from('lumen_goals')
          .insert(payload);
        throwIfRestError(error, 'Erro ao criar meta');
      }
      return goal;
    }

    const data = this.getLocalData(userId);
    if (isEdit) {
      if (!data.goals.some((g) => g.id === goal.id)) {
        throw new DbHttpError(404, 'Meta não encontrada.');
      }
      data.goals = data.goals.map((g) => (g.id === goal.id ? goal : g));
    } else {
      data.goals.push(goal);
    }
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return goal;
  }

  /**
   * Aplica o aporte (ou sua reversão, se negativo) e retorna o delta
   * REALMENTE aplicado: positivo é limitado ao que falta para o alvo
   * e negativo nunca deixa o saldo abaixo de zero. O cliente usa
   * esse delta no "Desfazer", que assim nunca tira mais do que entrou
   * nem deixa a meta abaixo do valor anterior ao aporte.
   */
  async contributeGoal(
    userId: string,
    goalId: string,
    amountCents: number
  ): Promise<number> {
    if (this.isPostgresActive() && this.pool) {
      const res = await this.pool.query(
        `WITH prev AS (
           SELECT current_cents FROM public.lumen_goals
           WHERE id = $2 AND user_id = $3 FOR UPDATE
         ), upd AS (
           UPDATE public.lumen_goals
           SET current_cents = CASE
                 WHEN $1 > 0 THEN LEAST(GREATEST(current_cents, target_cents), current_cents + $1)
                 ELSE GREATEST(0, current_cents + $1)
               END,
               updated_at = NOW()
           WHERE id = $2 AND user_id = $3
           RETURNING current_cents
         )
         SELECT prev.current_cents AS prev_cents, upd.current_cents AS next_cents
         FROM prev, upd`,
        [amountCents, goalId, userId]
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new DbHttpError(404, 'Meta não encontrada.');
      }
      return Number(res.rows[0].next_cents) - Number(res.rows[0].prev_cents);
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { data, error } = await this.supabaseAdmin
        .from('lumen_goals')
        .select('target_cents, current_cents')
        .eq('id', goalId)
        .eq('user_id', userId)
        .limit(1);
      throwIfRestError(error, 'Erro ao buscar meta');
      if (!data || data.length === 0) {
        throw new DbHttpError(404, 'Meta não encontrada.');
      }
      const { nextCurrentCents, appliedCents } = applyGoalContribution(
        {
          currentCents: Number(data[0].current_cents),
          targetCents: Number(data[0].target_cents),
        },
        amountCents
      );
      const updateRes = await this.supabaseAdmin
        .from('lumen_goals')
        .update({ current_cents: nextCurrentCents, updated_at: new Date().toISOString() })
        .eq('id', goalId)
        .eq('user_id', userId)
        .select('id');
      throwIfRestError(updateRes.error, 'Erro ao contribuir para a meta');
      return appliedCents;
    }

    const data = this.getLocalData(userId);
    const goal = data.goals.find((g) => g.id === goalId);
    if (!goal) {
      throw new DbHttpError(404, 'Meta não encontrada.');
    }
    const { nextCurrentCents, appliedCents } = applyGoalContribution(
      goal,
      amountCents
    );
    data.goals = data.goals.map((g) =>
      g.id === goalId ? { ...g, currentCents: nextCurrentCents } : g
    );
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return appliedCents;
  }

  async deleteGoal(userId: string, goalId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      await this.pool.query(
        `DELETE FROM public.lumen_goals WHERE id = $1 AND user_id = $2`,
        [goalId, userId]
      );
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { error } = await this.supabaseAdmin
        .from('lumen_goals')
        .delete()
        .eq('id', goalId)
        .eq('user_id', userId);
      throwIfRestError(error, 'Erro ao excluir meta');
      return;
    }

    const data = this.getLocalData(userId);
    data.goals = data.goals.filter((g) => g.id !== goalId);
    this.saveLocal();

    const rls = await this.getUserRlsClient(userId);
    if (rls) {
      await rls.from('lumen_goals').delete().eq('id', goalId).eq('user_id', userId);
    }
  }

  /* ---------------- CUSTOM CATEGORIES ---------------- */
  async listCategories(userId: string): Promise<CustomCategory[]> {
    const data = await this.getUserData(userId);
    return data.categories ?? [];
  }

  async createCategory(
    userId: string,
    input: { name?: unknown; kind?: unknown; icon?: unknown }
  ): Promise<CustomCategory> {
    const existing = await this.listCategories(userId);
    const validated = validateCategoryInput(input, existing);
    if (typeof validated === 'string') {
      throw new DbHttpError(400, validated);
    }
    const category: CustomCategory = {
      id: `cat_${crypto.randomUUID()}`,
      ...validated,
      createdAt: new Date().toISOString(),
    };

    if (this.isPostgresActive() && this.pool) {
      try {
        await this.pool.query(
          `INSERT INTO public.lumen_categories (id, user_id, name, kind, icon, updated_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [category.id, userId, category.name, category.kind, category.icon]
        );
      } catch (err) {
        if ((err as { code?: string }).code === '23505') {
          throw new DbHttpError(
            409,
            `Você já tem uma categoria chamada “${category.name}”.`
          );
        }
        throw err;
      }
      return category;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const { error } = await this.supabaseAdmin
        .from('lumen_categories')
        .insert({
          id: category.id,
          user_id: userId,
          name: category.name,
          kind: category.kind,
          icon: category.icon,
          updated_at: new Date().toISOString(),
        });
      if (error?.code === '23505') {
        throw new DbHttpError(
          409,
          `Você já tem uma categoria chamada “${category.name}”.`
        );
      }
      throwIfRestError(error, 'Erro ao criar categoria');
      return category;
    }

    const data = this.getLocalData(userId);
    data.categories = [...(data.categories ?? []), category];
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return category;
  }

  /**
   * Edita nome/ícone. O tipo é imutável (registros já usam o nome com o
   * tipo atual). Renomear atualiza lançamentos, assinaturas e orçamentos
   * que usam o nome antigo — em transação no Postgres; no REST, registros
   * primeiro e a categoria por último, para uma nova tentativa completar
   * o que faltou sem duplicar.
   */
  async updateCategory(
    userId: string,
    categoryId: string,
    input: { name?: unknown; kind?: unknown; icon?: unknown }
  ): Promise<CustomCategory> {
    assertSafeId(categoryId, 'categoria');
    const data = await this.getUserData(userId);
    const existing = data.categories ?? [];
    const current = existing.find((c) => c.id === categoryId);
    if (!current) {
      throw new DbHttpError(404, 'Categoria não encontrada.');
    }
    const validated = validateCategoryInput(
      { ...input, kind: input.kind ?? current.kind },
      existing,
      categoryId
    );
    if (typeof validated === 'string') {
      throw new DbHttpError(400, validated);
    }
    if (validated.kind !== current.kind) {
      throw new DbHttpError(
        400,
        'O tipo da categoria (receita/despesa) não pode ser alterado. Crie outra categoria se precisar.'
      );
    }
    const updated: CustomCategory = { ...current, ...validated };
    const renamed = validated.name !== current.name;

    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const res = await client.query(
          `UPDATE public.lumen_categories
           SET name = $1, icon = $2, updated_at = NOW()
           WHERE id = $3 AND user_id = $4`,
          [updated.name, updated.icon, categoryId, userId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Categoria não encontrada.');
        }
        if (renamed) {
          await client.query(
            `UPDATE public.lumen_transactions SET category = $1, updated_at = NOW()
             WHERE user_id = $2 AND type <> 'transfer' AND lower(category) = lower($3)`,
            [updated.name, userId, current.name]
          );
          await client.query(
            `UPDATE public.lumen_subscriptions SET category = $1, updated_at = NOW()
             WHERE user_id = $2 AND lower(category) = lower($3)`,
            [updated.name, userId, current.name]
          );
          await client.query(
            `UPDATE public.lumen_budgets SET category = $1, updated_at = NOW()
             WHERE user_id = $2 AND lower(category) = lower($3)`,
            [updated.name, userId, current.name]
          );
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        if ((err as { code?: string }).code === '23505') {
          throw new DbHttpError(
            409,
            `Você já tem uma categoria chamada “${updated.name}”.`
          );
        }
        throw err;
      } finally {
        client.release();
      }
      return updated;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const admin = this.supabaseAdmin;
      const nowIso = new Date().toISOString();
      if (renamed) {
        // Nome validado sem curingas (% _ \), então ilike é exato
        // ignorando maiúsculas.
        const txRes = await admin
          .from('lumen_transactions')
          .update({ category: updated.name, updated_at: nowIso })
          .eq('user_id', userId)
          .neq('type', 'transfer')
          .ilike('category', current.name);
        throwIfRestError(txRes.error, 'Erro ao renomear categoria nos lançamentos');
        const subRes = await admin
          .from('lumen_subscriptions')
          .update({ category: updated.name, updated_at: nowIso })
          .eq('user_id', userId)
          .ilike('category', current.name);
        throwIfRestError(subRes.error, 'Erro ao renomear categoria nas assinaturas');
        const budRes = await admin
          .from('lumen_budgets')
          .update({ category: updated.name, updated_at: nowIso })
          .eq('user_id', userId)
          .ilike('category', current.name);
        throwIfRestError(budRes.error, 'Erro ao renomear categoria no planejamento');
      }
      const { data: rows, error } = await admin
        .from('lumen_categories')
        .update({ name: updated.name, icon: updated.icon, updated_at: nowIso })
        .eq('id', categoryId)
        .eq('user_id', userId)
        .select('id');
      if (error?.code === '23505') {
        throw new DbHttpError(
          409,
          `Você já tem uma categoria chamada “${updated.name}”.`
        );
      }
      throwIfRestError(error, 'Erro ao atualizar categoria');
      if (!rows || rows.length === 0) {
        throw new DbHttpError(404, 'Categoria não encontrada.');
      }
      return updated;
    }

    // Local cru (inclui soft-deleted): renomear alcança também os
    // excluídos, para um eventual restaurar voltar com a categoria nova
    // — mesmo comportamento dos UPDATEs sem filtro de deleted_at no
    // Postgres/REST acima.
    const raw = this.getLocalData(userId);
    const renamedData = renamed
      ? renameCategoryInRecords(raw, current.name, updated.name)
      : raw;
    raw.transactions = renamedData.transactions;
    raw.subscriptions = renamedData.subscriptions;
    raw.budgets = renamedData.budgets;
    raw.categories = (raw.categories ?? []).map((c) =>
      c.id === categoryId ? updated : c
    );
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return updated;
  }

  /**
   * Exclui a categoria movendo os registros para a reserva padrão
   * ('Outros'/'Receitas') e removendo o orçamento dela. Retorna quantos
   * registros foram afetados.
   */
  async deleteCategory(
    userId: string,
    categoryId: string
  ): Promise<CategoryUsage> {
    assertSafeId(categoryId, 'categoria');
    const data = await this.getUserData(userId);
    const existing = data.categories ?? [];
    const current = existing.find((c) => c.id === categoryId);
    if (!current) {
      throw new DbHttpError(404, 'Categoria não encontrada.');
    }
    const usage = countCategoryUsage(current.name, data);

    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `UPDATE public.lumen_transactions SET category = $1, updated_at = NOW()
           WHERE user_id = $2 AND type = 'expense' AND lower(category) = lower($3)`,
          [FALLBACK_CATEGORY.expense, userId, current.name]
        );
        await client.query(
          `UPDATE public.lumen_transactions SET category = $1, updated_at = NOW()
           WHERE user_id = $2 AND type = 'income' AND lower(category) = lower($3)`,
          [FALLBACK_CATEGORY.income, userId, current.name]
        );
        await client.query(
          `UPDATE public.lumen_subscriptions SET category = $1, updated_at = NOW()
           WHERE user_id = $2 AND lower(category) = lower($3)`,
          [FALLBACK_CATEGORY.expense, userId, current.name]
        );
        await client.query(
          `DELETE FROM public.lumen_budgets
           WHERE user_id = $1 AND lower(category) = lower($2)`,
          [userId, current.name]
        );
        await client.query(
          `DELETE FROM public.lumen_categories WHERE id = $1 AND user_id = $2`,
          [categoryId, userId]
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return usage;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      const admin = this.supabaseAdmin;
      const nowIso = new Date().toISOString();
      const moveTx = async (type: 'expense' | 'income') => {
        const { error } = await admin
          .from('lumen_transactions')
          .update({ category: FALLBACK_CATEGORY[type], updated_at: nowIso })
          .eq('user_id', userId)
          .eq('type', type)
          .ilike('category', current.name);
        throwIfRestError(error, 'Erro ao mover lançamentos da categoria');
      };
      await moveTx('expense');
      await moveTx('income');
      const subRes = await admin
        .from('lumen_subscriptions')
        .update({ category: FALLBACK_CATEGORY.expense, updated_at: nowIso })
        .eq('user_id', userId)
        .ilike('category', current.name);
      throwIfRestError(subRes.error, 'Erro ao mover assinaturas da categoria');
      const budRes = await admin
        .from('lumen_budgets')
        .delete()
        .eq('user_id', userId)
        .ilike('category', current.name);
      throwIfRestError(budRes.error, 'Erro ao remover planejamento da categoria');
      const { error } = await admin
        .from('lumen_categories')
        .delete()
        .eq('id', categoryId)
        .eq('user_id', userId);
      throwIfRestError(error, 'Erro ao excluir categoria');
      return usage;
    }

    // Local cru: mover para a categoria reserva alcança também os
    // soft-deleted (idem Postgres/REST), mas a contagem de uso acima é
    // só dos visíveis.
    const raw = this.getLocalData(userId);
    const moved = moveCategoryRecordsToFallback(raw, current.name);
    raw.transactions = moved.transactions;
    raw.subscriptions = moved.subscriptions;
    raw.budgets = moved.budgets;
    raw.categories = (raw.categories ?? []).filter((c) => c.id !== categoryId);
    this.saveLocal();
    await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    return usage;
  }

  // "Limpar meus dados" apaga tudo de verdade, inclusive soft-deleted
  // (DELETE sem filtro de deleted_at nos três modos).
  async clearUserData(userId: string): Promise<void> {
    if (this.isPostgresActive() && this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`DELETE FROM public.lumen_transactions WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_subscriptions WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_budgets WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_goals WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_categories WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_credit_cards WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM public.lumen_accounts WHERE user_id = $1`, [userId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
      return;
    }

    if (this.isSupabaseRestActive() && this.supabaseAdmin) {
      for (const table of [
        'lumen_transactions',
        'lumen_subscriptions',
        'lumen_budgets',
        'lumen_goals',
        'lumen_categories',
        'lumen_credit_cards',
        'lumen_accounts',
      ]) {
        const { error } = await this.supabaseAdmin
          .from(table)
          .delete()
          .eq('user_id', userId);
        throwIfRestError(error, `Erro ao limpar ${table}`);
      }
      return;
    }

    const db = this.loadLocal();
    db.dataByUser[userId] = createEmptyUserData();
    this.saveLocal();
  }

}

export const lumenDb = new LumenDatabase();
