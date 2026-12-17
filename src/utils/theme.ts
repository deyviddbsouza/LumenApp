/**
 * Tema opcional do Lumen: claro (identidade padrão), escuro ou sistema.
 *
 * A preferência vive na conta (lumen_users.preferences, ver
 * utils/preferences e hooks/usePreferences); aqui fica o cache no
 * localStorage por usuário e a chave global "último tema usado", que o script
 * inline do index.html lê antes da primeira pintura para não piscar o
 * tema errado no login/intro. O padrão é claro: quem nunca mexeu não vê
 * mudança nenhuma.
 */

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'light';

/** Chave global lida pelo script de boot do index.html. */
export const THEME_BOOT_KEY = 'lumen-theme';

export const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: '#F7F7F4',
  dark: '#0C1017',
};

export function themePreferenceKey(userId: string): string {
  return `lumen-theme:${userId}`;
}

/** Qualquer valor estranho volta ao padrão (claro). */
export function parseThemePreference(raw: string | null): ThemePreference {
  return raw === 'dark' || raw === 'system' || raw === 'light'
    ? raw
    : DEFAULT_THEME_PREFERENCE;
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

export function loadThemePreference(userId: string): ThemePreference {
  try {
    return parseThemePreference(
      window.localStorage.getItem(themePreferenceKey(userId))
    );
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
}

export function saveThemePreference(
  userId: string,
  preference: ThemePreference
): void {
  try {
    window.localStorage.setItem(themePreferenceKey(userId), preference);
    // Espelho global para o boot (login/intro antes de saber o usuário).
    window.localStorage.setItem(THEME_BOOT_KEY, preference);
  } catch {
    // Armazenamento indisponível: a escolha vale só nesta sessão.
  }
}

export function systemPrefersDark(): boolean {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

/** Aplica o tema resolvido no <html> e acompanha o theme-color do PWA. */
export function applyTheme(resolved: ResolvedTheme): void {
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]'
  );
  if (meta) meta.content = THEME_COLORS[resolved];
}
