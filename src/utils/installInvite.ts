/**
 * Convite forte de instalação (PWA) na primeira visita em
 * celular/tablet.
 *
 * Forçar a instalação não é possível — nenhum site instala sozinho
 * nem obriga: o sistema sempre pede a confirmação da pessoa, e no
 * iOS/iPadOS nem existe prompt programático (é Compartilhar →
 * Adicionar à Tela de Início). Então o convite é forte, mas honesto:
 * aparece uma vez, tem "Agora não" claro e a recusa é lembrada por
 * um período generoso, sem bloquear o uso do site.
 *
 * Só timestamps/flags ficam no aparelho — nenhum dado pessoal.
 */

/** Recusa lembrada por 30 dias; depois o convite pode voltar uma vez. */
export const INSTALL_INVITE_DISMISS_DAYS = 30;

export const INSTALL_INVITE_DISMISSED_KEY =
  'lumen-install-invite-dismissed-at';
export const INSTALL_INVITE_INSTALLED_KEY =
  'lumen-install-invite-installed';

type InviteStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): InviteStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Modo privado/política do navegador: sem persistência, o
    // convite se comporta como primeira visita a cada abertura.
    return null;
  }
}

/** Já instalou (appinstalled ou rodando standalone): nunca mais convida. */
export function hasInstalledApp(
  storage: InviteStorage | null = defaultStorage()
): boolean {
  try {
    return storage?.getItem(INSTALL_INVITE_INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markAppInstalled(
  storage: InviteStorage | null = defaultStorage()
): void {
  try {
    storage?.setItem(INSTALL_INVITE_INSTALLED_KEY, '1');
  } catch {
    // Sem persistência: o standalone continua barrando o convite
    // dentro do app instalado.
  }
}

/** Recusou há menos de 30 dias? Valor corrompido/futuro não barra. */
export function wasInstallInviteDismissedRecently(
  now: number = Date.now(),
  storage: InviteStorage | null = defaultStorage()
): boolean {
  try {
    const raw = storage?.getItem(INSTALL_INVITE_DISMISSED_KEY);
    if (!raw) return false;
    const dismissedAt = Number(raw);
    if (!Number.isFinite(dismissedAt) || dismissedAt > now) return false;
    const windowMs = INSTALL_INVITE_DISMISS_DAYS * 24 * 60 * 60 * 1000;
    return now - dismissedAt < windowMs;
  } catch {
    return false;
  }
}

export function markInstallInviteDismissed(
  now: number = Date.now(),
  storage: InviteStorage | null = defaultStorage()
): void {
  try {
    storage?.setItem(INSTALL_INVITE_DISMISSED_KEY, String(now));
  } catch {
    // Sem persistência: pode reaparecer na próxima abertura.
  }
}

export interface InstallInviteEligibility {
  /** Celular ou tablet (desktop nunca recebe o convite automático). */
  isMobileOrTablet: boolean;
  /** Já roda instalado/standalone ou o appinstalled já disparou. */
  isInstalled: boolean;
  isIOS: boolean;
  /** Android/Chrome: prompt nativo capturado e pronto para disparar. */
  isInstallable: boolean;
  dismissedRecently: boolean;
  hasInstalled: boolean;
}

/**
 * Regra única de exibição. Fora do iOS, só convida com o prompt
 * nativo capturado: sem ele o botão "Instalar" seria um beco sem
 * saída (navegador embutido, critérios ainda não atendidos) — o
 * botão manual de instalar continua disponível nesses casos.
 */
export function shouldShowInstallInvite(
  eligibility: InstallInviteEligibility
): boolean {
  if (!eligibility.isMobileOrTablet) return false;
  if (eligibility.isInstalled || eligibility.hasInstalled) return false;
  if (eligibility.dismissedRecently) return false;
  return eligibility.isIOS || eligibility.isInstallable;
}
