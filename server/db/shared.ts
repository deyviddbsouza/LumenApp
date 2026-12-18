import crypto from 'crypto';
import path from 'path';
import { logError } from '../logError.ts';
import type { Account, Budget, CreditCard, CustomCategory, Goal, GoalContributionRecord, ProfileCustomField, Subscription, Transaction } from '../../src/types/lumen.ts';
import { sanitizeAvatarColor } from '../../src/utils/avatarColors.ts';
import { PROFILE_FIELD_LIMITS } from '../../src/utils/profileValidation.ts';
import {
  sanitizeStoredPreferences,
  type UserPreferences,
} from '../../src/utils/preferences.ts';

export type { UserPreferences };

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
  /**
   * Tema + lembretes guardados na conta; null = ainda não
   * sincronizou (o front sobe o localStorage na primeira vez).
   */
  preferences?: UserPreferences | null;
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
  goalContributions: GoalContributionRecord[];
  categories: CustomCategory[];
  /**
   * Transitório (não persiste): ocorrências de assinatura/recorrente
   * geradas NESTE carregamento, para a UI avisar honestamente quando
   * vários lançamentos pendentes aparecem de uma vez. Ausente/zero
   * nos carregamentos seguintes.
   */
  generatedOccurrences?: { count: number; capped: boolean; skippedBacklog?: number };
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

export interface StoredUserRecord extends UserProfile {
  passwordHash: string;
  sessionVersion?: number;
  /**
   * Prova do aceite de Termos/Privacidade (migração 010). Fica só
   * no registro interno: toPublicProfile NÃO expõe — o perfil
   * público não precisa disso; a exportação LGPD inclui à parte.
   * null = conta anterior ao aceite (ou adotada via Supabase).
   */
  termsAcceptedAt?: string | null;
  termsVersion?: string | null;
}

export interface TermsAcceptance {
  termsAcceptedAt: string | null;
  termsVersion: string | null;
}

/** Aceite gravado numa linha de lumen_users (nulls se ausente). */
export function mapRowToTermsAcceptance(
  r: Record<string, unknown>
): TermsAcceptance {
  return {
    termsAcceptedAt: r.terms_accepted_at
      ? new Date(String(r.terms_accepted_at)).toISOString()
      : null,
    termsVersion: r.terms_version ? String(r.terms_version) : null,
  };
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

/**
 * Carimbo da cascata de exclusão (conta/cartão): o Desfazer restaura
 * os lançamentos com deleted_at idêntico ao da conta/cartão, então o
 * carimbo precisa ser único entre os vinculados — lançamento excluído
 * no mesmo milissegundo não pode voltar junto. Fica sempre depois do
 * maior deleted_at já existente entre os vinculados.
 */
export function cascadeDeletedAt(
  existingMaxIso: string | Date | null | undefined
): string {
  const now = Date.now();
  const existing = existingMaxIso
    ? new Date(existingMaxIso).getTime()
    : Number.NaN;
  const stamp = Number.isNaN(existing) ? now : Math.max(now, existing + 1);
  return new Date(stamp).toISOString();
}

export interface LocalDatabaseFile {
  users: Record<string, StoredUserRecord>;
  dataByUser: Record<string, UserFinancialData>;
}

export const LOCAL_DB_PATH = process.env.VERCEL
  ? '/tmp/.lumen_server_data.json'
  : path.resolve(process.cwd(), '.lumen_server_data.json');

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseCustomFields(raw: unknown): ProfileCustomField[] {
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
  // Tetos também na leitura/sync: metadado ou linha legada com lixo
  // gigante não volta pra UI nem é regravado sem limite. A rota de
  // perfil rejeita o excesso com 400 antes de chegar aqui.
  return arr
    .filter(
      (item): item is ProfileCustomField =>
        Boolean(item && typeof item.label === 'string' && typeof item.value === 'string')
    )
    .map((item) => ({
      id:
        typeof item.id === 'string' &&
        item.id &&
        item.id.length <= PROFILE_FIELD_LIMITS.customFieldId
          ? item.id
          : `pf_${crypto.randomUUID()}`,
      label: item.label.trim().slice(0, PROFILE_FIELD_LIMITS.customFieldLabel),
      value: item.value.trim().slice(0, PROFILE_FIELD_LIMITS.customFieldValue),
    }))
    .filter((item) => item.label.length > 0 && item.value.length > 0)
    .slice(0, PROFILE_FIELD_LIMITS.customFields);
}

export function mapRowToProfile(r: Record<string, unknown>): UserProfile {
  return {
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    // Cor gravada fora da lista permitida (legado) não chega à UI.
    avatarColor: sanitizeAvatarColor(r.avatar_color),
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
    preferences: sanitizeStoredPreferences(r.preferences),
    createdAt: r.created_at
      ? new Date(String(r.created_at)).toISOString()
      : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : undefined,
  };
}

export function toPublicProfile(u: StoredUserRecord): UserProfile {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    avatarColor: sanitizeAvatarColor(u.avatarColor),
    phone: u.phone,
    city: u.city,
    occupation: u.occupation,
    birthDate: u.birthDate,
    monthlyIncomeCents: u.monthlyIncomeCents ?? null,
    bio: u.bio,
    customFields: Array.isArray(u.customFields) ? u.customFields : [],
    preferences: sanitizeStoredPreferences(u.preferences),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt ?? u.createdAt,
  };
}

export function toUserMetadataPayload(profile: Partial<UserProfile>) {
  return {
    name: profile.name,
    avatar_color: sanitizeAvatarColor(profile.avatarColor),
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
    goalContributions: [],
    categories: [],
  };
}

/** Colunas de transação devolvidas ao cliente (sem deleted_at). */
export const TRANSACTION_COLUMNS =
  'id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, recurrence_source_id, recurrence_occurrence_date, split_group_id, reconciled_at, is_balance_adjustment, notes, external_id';

/**
 * Colunas sem reconciled_at/is_balance_adjustment: fallback se a
 * migração 015 ainda não foi aplicada (o "conferido" só não
 * persiste até ela rodar; ordem segura é 015 antes do deploy).
 */
export const TRANSACTION_COLUMNS_NO_RECONCILED =
  'id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, recurrence_source_id, recurrence_occurrence_date, split_group_id, notes, external_id';

/**
 * Colunas sem split_group_id: fallback se a migração 013 ainda não
 * foi aplicada (o vínculo da divisão só não persiste até ela rodar;
 * ordem segura é 013 antes do deploy).
 */
export const TRANSACTION_COLUMNS_NO_SPLIT =
  'id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, recurrence_source_id, recurrence_occurrence_date, notes, external_id';

/**
 * Colunas sem as de recorrência: fallback se a migração 012 ainda
 * não foi aplicada (deploy fora de ordem não derruba o app; o
 * vínculo da ocorrência só não persiste até a migração rodar).
 */
export const TRANSACTION_COLUMNS_NO_RECURRENCE =
  'id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, notes, external_id';

/**
 * Colunas sem installment_group_id nem recorrência: fallback se as
 * migrações 011/012 ainda não foram aplicadas.
 */
export const TRANSACTION_COLUMNS_LEGACY =
  'id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, external_id';

/** Erro de coluna inexistente (Postgres 42703 / PostgREST PGRST204). */
export function isMissingColumnError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === '42703' || code === 'PGRST204';
}

export function mapRowToTransaction(r: Record<string, unknown>): Transaction {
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
    installmentGroupId: r.installment_group_id
      ? String(r.installment_group_id)
      : undefined,
    recurrenceSourceId: r.recurrence_source_id
      ? String(r.recurrence_source_id)
      : undefined,
    recurrenceOccurrenceDate: r.recurrence_occurrence_date
      ? String(r.recurrence_occurrence_date)
      : undefined,
    splitGroupId: r.split_group_id ? String(r.split_group_id) : undefined,
    reconciledAt: r.reconciled_at
      ? new Date(String(r.reconciled_at)).toISOString()
      : undefined,
    isBalanceAdjustment: r.is_balance_adjustment ? true : undefined,
    notes: r.notes ? String(r.notes) : undefined,
    externalId: r.external_id ? String(r.external_id) : undefined,
  };
}

export function mapRowToBudget(r: Record<string, unknown>): Budget {
  return {
    id: String(r.id),
    category: String(r.category),
    limitCents: Number(r.limit_cents),
    month: r.month ? String(r.month) : undefined,
    rollover: r.rollover ? true : undefined,
    kind: r.kind === 'total' ? 'total' : undefined,
  };
}

export function mapRowToGoal(r: Record<string, unknown>): Goal {
  return {
    id: String(r.id),
    title: String(r.title),
    targetCents: Number(r.target_cents),
    currentCents: Number(r.current_cents),
    monthlyTargetCents: Number(r.monthly_target_cents),
    targetDate: String(r.target_date),
    linkedAccountId: r.linked_account_id ? String(r.linked_account_id) : undefined,
    linkedBaselineCents:
      r.linked_baseline_cents !== null && r.linked_baseline_cents !== undefined
        ? Number(r.linked_baseline_cents)
        : undefined,
  };
}

export function mapRowToGoalContribution(
  r: Record<string, unknown>
): GoalContributionRecord {
  return {
    id: String(r.id),
    goalId: String(r.goal_id),
    amountCents: Number(r.amount_cents),
    date: String(r.date),
    accountId: r.account_id ? String(r.account_id) : undefined,
    transactionId: r.transaction_id ? String(r.transaction_id) : undefined,
    recordOnly: r.record_only === undefined ? true : Boolean(r.record_only),
    reversedAt: r.reversed_at
      ? new Date(String(r.reversed_at)).toISOString()
      : undefined,
  };
}

export function mapRowToCategory(r: Record<string, unknown>): CustomCategory {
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
