/**
 * Modo privacidade (ocultar valores): a escolha vive na conta
 * (lumen_users.preferences, ver utils/preferences e
 * hooks/usePreferences); aqui fica o cache no localStorage por
 * usuário e a chave global "última escolha neste aparelho", lida
 * na abertura antes de qualquer valor renderizar — sem isso, quem
 * ocultou os saldos via tudo de novo ao reabrir o app.
 *
 * O cache guarda só o booleano, nenhum valor: manter no logout é
 * seguro e é o que evita a piscada no próximo login neste aparelho
 * (a conta reconcilia e vence assim que a sessão volta).
 */

export const DEFAULT_PRIVACY_HIDDEN = false;

/** Chave global da última escolha neste aparelho (boot anti-piscada). */
export const PRIVACY_BOOT_KEY = 'lumen-privacy-hidden';

export function privacyHiddenKey(userId: string): string {
  return `lumen-privacy-hidden:${userId}`;
}

/** Só 'true' oculta; qualquer outro valor volta ao padrão (mostrar). */
export function parsePrivacyHidden(raw: string | null): boolean {
  return raw === 'true';
}

/** Última escolha neste aparelho, para o primeiro render. */
export function loadBootPrivacyHidden(): boolean {
  try {
    return parsePrivacyHidden(window.localStorage.getItem(PRIVACY_BOOT_KEY));
  } catch {
    return DEFAULT_PRIVACY_HIDDEN;
  }
}

/**
 * Escolha guardada para este usuário neste aparelho; null quando
 * nunca houve (distingue "nunca escolheu" de "escolheu mostrar",
 * para a primeira sincronização subir a escolha certa).
 */
export function loadPrivacyHidden(userId: string): boolean | null {
  try {
    const raw = window.localStorage.getItem(privacyHiddenKey(userId));
    return raw === null ? null : parsePrivacyHidden(raw);
  } catch {
    return null;
  }
}

export function savePrivacyHidden(userId: string, hidden: boolean): void {
  try {
    window.localStorage.setItem(privacyHiddenKey(userId), String(hidden));
    // Espelho global para o boot (antes de saber o usuário).
    window.localStorage.setItem(PRIVACY_BOOT_KEY, String(hidden));
  } catch {
    // Armazenamento indisponível: a escolha vale só nesta sessão.
  }
}
