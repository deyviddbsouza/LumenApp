import {
  DEFAULT_REMINDER_PREFS,
  type ReminderKind,
  type ReminderPrefs,
} from './reminders.ts';
import {
  DEFAULT_THEME_PREFERENCE,
  type ThemePreference,
} from './theme.ts';

/**
 * Preferências do usuário sincronizadas na conta (tema, lembretes
 * e modo privacidade).
 *
 * Fonte única de formato/validação para front e servidor: o servidor
 * grava em `lumen_users.preferences` (jsonb) e o front usa o
 * localStorage só como cache anti-flash/offline. Antes cada aparelho
 * tinha a sua cópia e quem entrava no celular e no computador
 * configurava duas vezes.
 *
 * Formato gravado (sempre completo quando escrito pelo app):
 *   { theme: 'light'|'dark'|'system',
 *     reminders: { 'card-due': bool, 'overdue-pending': bool,
 *                  'budget-limit': bool },
 *     privacyHidden: bool }
 * Conta que nunca sincronizou: coluna '{}' (ou null em registro
 * antigo) = "sem preferências na conta" — o front sobe o que está
 * no localStorage na primeira vez.
 *
 * `privacyHidden` é opcional porque conta sincronizada antes dele
 * existir não tem a chave: ausência não é "mostrar valores" — é
 * "ainda não subiu", e o front sobe a escolha do aparelho uma vez
 * (ver hooks/usePreferences). Depois de gravado, a conta vence.
 */

export interface UserPreferences {
  theme: ThemePreference;
  reminders: ReminderPrefs;
  privacyHidden?: boolean;
}

/** Patch parcial: só o que mudou (merge é feito no servidor). */
export interface UserPreferencesPatch {
  theme?: ThemePreference;
  reminders?: Partial<ReminderPrefs>;
  privacyHidden?: boolean;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  theme: DEFAULT_THEME_PREFERENCE,
  reminders: { ...DEFAULT_REMINDER_PREFS },
};

const THEME_VALUES: readonly ThemePreference[] = ['light', 'dark', 'system'];
const REMINDER_KINDS: readonly ReminderKind[] = [
  'card-due',
  'overdue-pending',
  'budget-limit',
  'goal-overdue',
  'subscription-renewal',
  'negative-projected-balance',
  'card-limit',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export type PreferencesPatchValidation =
  | { valid: true; patch: UserPreferencesPatch }
  | { valid: false; error: string };

/**
 * Valida um patch vindo do cliente. Estrito de propósito: chave
 * desconhecida, tipo errado ou patch vazio é 400 sem gravar nada —
 * ignorar em silêncio esconderia bug do cliente e deixaria a coluna
 * virar depósito de lixo (o mesmo critério dos campos do perfil).
 */
export function validatePreferencesPatch(
  raw: unknown
): PreferencesPatchValidation {
  const error = 'Preferências inválidas.';
  if (!isPlainObject(raw)) return { valid: false, error };

  const patch: UserPreferencesPatch = {};
  for (const key of Object.keys(raw)) {
    if (key !== 'theme' && key !== 'reminders' && key !== 'privacyHidden') {
      return { valid: false, error };
    }
  }

  if (raw.theme !== undefined) {
    if (
      typeof raw.theme !== 'string' ||
      !THEME_VALUES.includes(raw.theme as ThemePreference)
    ) {
      return { valid: false, error: 'Tema inválido.' };
    }
    patch.theme = raw.theme as ThemePreference;
  }

  if (raw.reminders !== undefined) {
    if (!isPlainObject(raw.reminders)) return { valid: false, error };
    const reminders: Partial<ReminderPrefs> = {};
    for (const [kind, value] of Object.entries(raw.reminders)) {
      if (!REMINDER_KINDS.includes(kind as ReminderKind)) {
        return { valid: false, error };
      }
      if (typeof value !== 'boolean') return { valid: false, error };
      reminders[kind as ReminderKind] = value;
    }
    if (Object.keys(reminders).length === 0) {
      return { valid: false, error };
    }
    patch.reminders = reminders;
  }

  if (raw.privacyHidden !== undefined) {
    if (typeof raw.privacyHidden !== 'boolean') {
      return { valid: false, error };
    }
    patch.privacyHidden = raw.privacyHidden;
  }

  if (
    patch.theme === undefined &&
    patch.reminders === undefined &&
    patch.privacyHidden === undefined
  ) {
    return { valid: false, error };
  }
  return { valid: true, patch };
}

/**
 * Lê o valor gravado (coluna jsonb, registro local antigo, metadado):
 * devolve as preferências completas ou null quando a conta ainda não
 * tem nenhuma (null, '{}', lixo). Chave inválida dentro de um objeto
 * parcialmente válido cai no padrão daquela chave em vez de derrubar
 * a leitura — quem gravou foi uma versão anterior, não um atacante;
 * a escrita nova continua estrita (validatePreferencesPatch).
 */
export function sanitizeStoredPreferences(
  raw: unknown
): UserPreferences | null {
  const parsed =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as unknown;
          } catch {
            return null;
          }
        })()
      : raw;
  if (!isPlainObject(parsed)) return null;

  const hasTheme =
    typeof parsed.theme === 'string' &&
    THEME_VALUES.includes(parsed.theme as ThemePreference);
  const rawReminders = isPlainObject(parsed.reminders)
    ? parsed.reminders
    : null;
  const hasReminders = Boolean(
    rawReminders &&
      REMINDER_KINDS.some(
        (kind) => typeof rawReminders[kind] === 'boolean'
      )
  );
  const hasPrivacy = typeof parsed.privacyHidden === 'boolean';
  if (!hasTheme && !hasReminders && !hasPrivacy) return null;

  const reminders: ReminderPrefs = { ...DEFAULT_REMINDER_PREFS };
  if (rawReminders) {
    for (const kind of REMINDER_KINDS) {
      if (typeof rawReminders[kind] === 'boolean') {
        reminders[kind] = rawReminders[kind] as boolean;
      }
    }
  }
  return {
    theme: hasTheme
      ? (parsed.theme as ThemePreference)
      : DEFAULT_THEME_PREFERENCE,
    reminders,
    // Ausente continua ausente (conta antiga): quem lê sabe que a
    // escolha do aparelho ainda não subiu, em vez de presumir false.
    ...(hasPrivacy
      ? { privacyHidden: parsed.privacyHidden as boolean }
      : {}),
  };
}

/** Aplica um patch parcial sobre a base (conta ou padrão). */
export function mergePreferences(
  base: UserPreferences | null | undefined,
  patch: UserPreferencesPatch
): UserPreferences {
  const current = base ?? DEFAULT_USER_PREFERENCES;
  const privacyHidden = patch.privacyHidden ?? current.privacyHidden;
  return {
    theme: patch.theme ?? current.theme,
    reminders: { ...current.reminders, ...(patch.reminders ?? {}) },
    // Patch de tema/lembrete não inventa privacyHidden numa conta
    // antiga: a chave só nasce quando a escolha é conhecida.
    ...(privacyHidden !== undefined ? { privacyHidden } : {}),
  };
}
