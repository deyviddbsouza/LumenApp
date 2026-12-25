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
   * Tema, lembretes e privacidade guardados na conta; null = ainda não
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

/**
 * Metadados enviados ao Supabase Auth (user_metadata): SOMENTE o
 * mínimo para exibição (nome + cor do avatar). Telefone, cidade,
 * ocupação, nascimento, renda, bio e campos personalizados (que
 * podem conter CPF/CNPJ/PIX) NÃO são copiados: user_metadata é
 * legível pelo próprio token do usuário e replicado em todo JWT,
 * então dado sensível ali vaza para qualquer lugar que logue o
 * token. A fonte única desses campos é lumen_users.
 *
 * Atenção: isto só para de ESCREVER. Contas antigas podem ainda ter
 * os campos gravados em auth.users.raw_user_meta_data — a limpeza
 * retroativa é passo administrativo (SQL no Supabase removendo as
 * chaves phone/city/occupation/birth_date/monthly_income_cents/
 * bio/custom_fields), não feita por este código.
 */
export function toUserMetadataPayload(profile: Partial<UserProfile>) {
  return {
    name: profile.name,
    avatar_color: sanitizeAvatarColor(profile.avatarColor),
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

/*
 * Hash de senha scrypt versionado.
 *
 * Formato atual (v2): `v2:N:r:p:saltHex:hashHex` com os parâmetros
 * recomendados pela OWASP para scrypt (N=2^17, r=8, p=1, ~128 MiB
 * por derivação). Medido neste ambiente: ~0,5s por hash/verificação
 * (o padrão antigo do Node, N=2^14, levava ~0,06s) — bem abaixo de
 * qualquer timeout serverless, e o custo é justamente a defesa
 * contra força bruta offline se o banco vazar. O teto de memória
 * (maxmem) precisa ser explícito: o padrão do Node (32 MiB)
 * rejeitaria N=2^17.
 *
 * Formato legado: `saltHex:hashHex` (padrões antigos do Node
 * N=2^14, r=8, p=1, keylen 64) continua verificando — ninguém é
 * trancado fora — e o login faz rehash transparente para v2 quando
 * a senha confere (needsPasswordRehash). Os parâmetros gravados no
 * hash são validados com tetos antes de derivar: um hash adulterado
 * no banco não pode pedir N gigante e virar DoS de CPU/memória.
 */
export const PASSWORD_HASH_VERSION = 'v2';
export const SCRYPT_PARAMS = { N: 131072, r: 8, p: 1, keylen: 64 } as const;
const LEGACY_SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 } as const;
/** Folga sobre os ~128 MiB de N=2^17/r=8; teto, não alocação fixa. */
const SCRYPT_MAXMEM = 256 * 1024 * 1024;

interface ScryptParams {
  N: number;
  r: number;
  p: number;
  keylen: number;
}

function scryptAsync(
  password: string,
  salt: string,
  params: ScryptParams
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      params.keylen,
      { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
      (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      }
    );
  });
}

interface ParsedPasswordHash {
  params: ScryptParams;
  salt: string;
  keyHex: string;
  /** true quando já está no formato/custo atuais (sem rehash). */
  current: boolean;
}

function parsePasswordHash(storedHash: string): ParsedPasswordHash | null {
  if (!storedHash || typeof storedHash !== 'string') return null;
  const parts = storedHash.trim().split(':');
  if (parts[0] === PASSWORD_HASH_VERSION) {
    if (parts.length !== 6) return null;
    const [, nRaw, rRaw, pRaw, salt, keyHex] = parts as [
      string, string, string, string, string, string,
    ];
    const N = Number(nRaw);
    const r = Number(rRaw);
    const p = Number(pRaw);
    // Tetos anti-DoS: N potência de dois entre 2^10 e 2^18 (o dobro
    // do atual, para um aumento futuro não invalidar hashes), r/p
    // pequenos, salt/hash em hex de tamanho são.
    const isPowerOfTwo = Number.isInteger(N) && N > 0 && (N & (N - 1)) === 0;
    if (
      !isPowerOfTwo ||
      N < 1024 ||
      N > 262144 ||
      !Number.isInteger(r) || r < 1 || r > 16 ||
      !Number.isInteger(p) || p < 1 || p > 4 ||
      !/^[0-9a-f]{16,64}$/i.test(salt) ||
      !/^[0-9a-f]{64,128}$/i.test(keyHex) ||
      keyHex.length % 2 !== 0
    ) {
      return null;
    }
    const keylen = keyHex.length / 2;
    return {
      params: { N, r, p, keylen },
      salt,
      keyHex,
      current:
        N >= SCRYPT_PARAMS.N &&
        r >= SCRYPT_PARAMS.r &&
        p >= SCRYPT_PARAMS.p &&
        keylen >= SCRYPT_PARAMS.keylen,
    };
  }
  // Legado `salt:hash` (salt hex usado como string, como sempre foi).
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [salt, keyHex] = parts as [string, string];
  if (!/^[0-9a-f]+$/i.test(keyHex) || keyHex.length % 2 !== 0) return null;
  return {
    params: { ...LEGACY_SCRYPT_PARAMS, keylen: keyHex.length / 2 },
    salt,
    keyHex,
    current: false,
  };
}

/** Hash assíncrono (não bloqueia o event loop), formato v2 versionado. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, SCRYPT_PARAMS)).toString('hex');
  return `${PASSWORD_HASH_VERSION}:${SCRYPT_PARAMS.N}:${SCRYPT_PARAMS.r}:${SCRYPT_PARAMS.p}:${salt}:${derived}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parsed = parsePasswordHash(storedHash);
  if (!parsed) return false;
  try {
    const keyBuf = Buffer.from(parsed.keyHex, 'hex');
    const derivedBuf = await scryptAsync(password, parsed.salt, parsed.params);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

/**
 * O hash gravado está abaixo do custo/formato atual? Usado no login
 * para rehash transparente (só depois de a senha conferir — sem a
 * senha em texto puro não há como re-derivar). Hash ilegível conta
 * como "precisa", mas ele nunca verifica, então nunca chega lá.
 */
export function needsPasswordRehash(storedHash: string): boolean {
  const parsed = parsePasswordHash(storedHash);
  return !parsed || !parsed.current;
}

/*
 * Blocklist local de senhas comuns (server-side, sem chamada
 * externa): as regras de complexidade sozinhas aceitam
 * "Senha123!", "Flamengo1!" e afins, que são as primeiras que um
 * ataque de dicionário testa. A comparação normaliza caixa,
 * acentos e leetspeak básico e ignora dígitos/símbolos das pontas,
 * então "S3nha123!" cai na mesma entrada que "senha". Também barra
 * senha contendo o e-mail (parte antes do @), pedaços do nome ou
 * "lumen" — dados que um atacante conhece ou adivinha.
 *
 * A mensagem de erro é única e genérica: não diz QUAL regra pegou
 * (não vira oráculo para ajustar a senha até passar raspando).
 */
export const WEAK_PASSWORD_MESSAGE =
  'Essa senha é muito comum ou fácil de adivinhar. Escolha outra senha, diferente do seu nome e do seu e-mail.';

const COMMON_PASSWORD_BASES = new Set([
  // PT-BR
  'senha', 'senhas', 'minhasenha', 'novasenha', 'senha123', '123senha',
  'brasil', 'brasileiro', 'futebol', 'flamengo', 'corinthians',
  'palmeiras', 'saopaulo', 'santos', 'gremio', 'atletico', 'botafogo',
  'vasco', 'cruzeiro', 'bahia', 'fortaleza', 'ceara', 'sport',
  'teamo', 'amor', 'deus', 'jesus', 'cristo', 'familia', 'felicidade',
  'sucesso', 'dinheiro', 'riqueza', 'vitoria', 'campeao', 'guerreiro',
  'princesa', 'principe', 'gatinha', 'gatinho', 'cachorro', 'gato',
  'cachorrinho', 'borboleta', 'estrela', 'anjinho', 'anjo', 'vida',
  'minhavida', 'meuamor', 'querida', 'querido', 'linda', 'lindo',
  'gostosa', 'gostoso', 'safada', 'safado', 'putaria', 'caralho',
  'merda', 'porra', 'fodase', 'cuzinho', 'buceta', 'xoxota',
  'maria', 'joao', 'jose', 'ana', 'pedro', 'paulo', 'lucas', 'gabriel',
  'rafael', 'felipe', 'bruno', 'carlos', 'fernanda', 'juliana',
  'amanda', 'beatriz', 'mariana', 'camila', 'larissa', 'vitoria',
  'admin', 'administrador', 'usuario', 'convidado', 'visitante',
  'teste', 'testando', 'exemplo', 'padrao', 'mudar', 'trocar',
  'bemvindo', 'bemvinda', 'acesso', 'entrar', 'login', 'conta',
  'segredo', 'seguranca', 'protegido', 'privado', 'publico',
  'janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho',
  'agosto', 'setembro', 'outubro', 'novembro', 'dezembro', 'verao',
  'inverno', 'primavera', 'outono', 'segunda', 'terca', 'quarta',
  'quinta', 'sexta', 'sabado', 'domingo', 'hoje', 'amanha', 'ontem',
  'cavalo', 'dragao', 'tigre', 'leao', 'aguia', 'lobo', 'urso',
  'cobra', 'touro', 'cavaleiro', 'samurai', 'ninja', 'pirata',
  'batman', 'superman', 'homemaranha', 'naruto', 'goku', 'pokemon',
  'minecraft', 'fortnite', 'roblox', 'freefire', 'fifa', 'pes',
  'celular', 'computador', 'internet', 'google', 'facebook',
  'instagram', 'whatsapp', 'youtube', 'netflix', 'spotify',
  'lumen', 'lumenapp', 'meulumen', 'financas', 'financeiro',
  'dinheiro123', 'banco', 'nubank', 'itau', 'bradesco', 'santander',
  'caixa', 'pix', 'cartao', 'credito', 'debito', 'salario',
  // EN / universais
  'password', 'passwords', 'passw0rd', 'p@ssw0rd', 'letmein', 'welcome',
  'admin123', 'administrator', 'root', 'user', 'guest', 'default',
  'changeme', 'secret', 'master', 'super', 'power', 'strong',
  'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbn', 'zxcvbnm',
  'qazwsx', 'qweasd', 'qwe123', 'abc123', 'abcd1234', 'a1b2c3',
  '123456', '1234567', '12345678', '123456789', '1234567890',
  '098765', '654321', '111111', '000000', '123123', '112233',
  '121212', '123321', '666666', '777777', '888888', '999999',
  'iloveyou', 'monkey', 'dragon', 'football', 'baseball', 'sunshine',
  'princess', 'superman', 'batman', 'shadow', 'michael', 'jennifer',
  'computer', 'internet', 'soccer', 'hockey', 'killer', 'george',
  'charlie', 'andrew', 'joshua', 'daniel', 'jessica', 'pepper',
  'freedom', 'whatever', 'nicole', 'samantha', 'summer', 'winter',
  'spring', 'autumn', 'hello', 'world', 'love', 'god', 'sex',
  'starwars', 'pokemon', 'naruto', 'lol123', 'password1', 'senha1',
]);

/**
 * Substrings que denunciam senha de dicionário mesmo com enfeite.
 * "senha"/"password" ficam fora de propósito: como substring
 * barrariam frases como "SenhaForte..." — o núcleo exato
 * ("Senha123!" -> "senha") já cai na lista de bases.
 */
const COMMON_PASSWORD_SUBSTRINGS = [
  'qwerty', '123456', '654321', 'abcdef',
  'asdfgh', 'zxcvbn', 'flamengo', 'corinthians', 'futebol',
  'iloveyou', 'letmein', 'lumen',
];

function normalizeForBlocklist(value: string, leet = true): string {
  const plain = value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/[^a-z0-9]/g, '');
  if (!leet) return plain;
  return plain
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't');
}

/**
 * Erro pt-BR se a senha nova é comum/adivinhável, ou null se passa.
 * Roda DEPOIS de validatePassword (complexidade/tamanho) e só no
 * servidor: a lista não vai para o bundle do front.
 */
export function weakPasswordError(
  password: string,
  context: { email?: string; name?: string } = {}
): string | null {
  const normalized = normalizeForBlocklist(password);
  const plain = normalizeForBlocklist(password, false);
  if (!normalized) return WEAK_PASSWORD_MESSAGE;
  // Núcleo sem dígitos das pontas: "Senha2024!" -> "senha". O núcleo
  // sai da forma sem leet ("Teamo123!" -> "teamo", não "teamoi").
  const core = plain.replace(/^[0-9]+/, '').replace(/[0-9]+$/, '');
  if (
    COMMON_PASSWORD_BASES.has(normalized) ||
    COMMON_PASSWORD_BASES.has(plain) ||
    COMMON_PASSWORD_BASES.has(core) ||
    // Núcleo com leet desfeito: "S3nha#2024" -> núcleo "s3nha" -> "senha".
    COMMON_PASSWORD_BASES.has(normalizeForBlocklist(core)) ||
    COMMON_PASSWORD_SUBSTRINGS.some(
      (sub) => normalized.includes(sub) || plain.includes(sub)
    )
  ) {
    return WEAK_PASSWORD_MESSAGE;
  }
  // Sequências/repetições óbvias que escapam das listas.
  if (/^(.)\1+$/.test(normalized)) return WEAK_PASSWORD_MESSAGE;
  const personal: string[] = [];
  if (context.email) {
    const local = context.email.split('@')[0] ?? '';
    personal.push(normalizeForBlocklist(local));
  }
  if (context.name) {
    for (const part of context.name.split(/\s+/)) {
      personal.push(normalizeForBlocklist(part));
    }
  }
  for (const piece of personal) {
    // Pedaços de 3 letras (ex.: "ana" dentro de "banana") gerariam
    // falso positivo demais; 4+ já cobre nome/e-mail adivinhável.
    if (
      piece.length >= 4 &&
      (normalized.includes(piece) || plain.includes(piece))
    ) {
      return WEAK_PASSWORD_MESSAGE;
    }
  }
  return null;
}
