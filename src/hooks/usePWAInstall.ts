import { useEffect, useState } from 'react';
import { markAppInstalled } from '../utils/installInvite';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/**
 * Estado de instalação compartilhado por todos os consumidores
 * (botão da TopBar/sidebar/login e o convite automático).
 *
 * A captura do beforeinstallprompt é global e começa na importação
 * do módulo — não no mount de um componente. O evento dispara uma
 * vez só, possivelmente ainda na tela de login; se cada botão só
 * escutasse depois de montar (ex.: convite montado após entrar), o
 * prompt já teria passado e o botão "Instalar" ficaria sem ação.
 * preventDefault aqui também segura o mini-infobar do Chrome: quem
 * convida é a interface do Lumen, no momento certo.
 */
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedByEvent = false;
let globalListenersInstalled = false;
const subscribers = new Set<() => void>();

function notifySubscribers() {
  subscribers.forEach((notify) => notify());
}

function ensureGlobalListeners() {
  if (globalListenersInstalled || typeof window === 'undefined') return;
  globalListenersInstalled = true;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notifySubscribers();
  });
  window.addEventListener('appinstalled', () => {
    installedByEvent = true;
    deferredPrompt = null;
    markAppInstalled();
    notifySubscribers();
  });
}

ensureGlobalListeners();

export interface InstallEnvironment {
  isStandalone: boolean;
  isIOS: boolean;
  /** Celular ou tablet (inclui iPad e tablet Android). */
  isMobileOrTablet: boolean;
}

/** Detecção pura a partir de UA/plataforma/toque/largura. */
export function detectInstallEnvironment(env: {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  standaloneDisplayMode: boolean;
  navigatorStandalone?: boolean;
  coarsePointer: boolean;
  viewportWidth: number;
}): InstallEnvironment {
  const ua = env.userAgent.toLowerCase();
  const isStandalone =
    env.standaloneDisplayMode || env.navigatorStandalone === true;
  // iPadOS se apresenta como MacIntel: o toque entrega o tablet.
  const isIOS =
    /iphone|ipad|ipod/.test(ua) ||
    (env.platform === 'MacIntel' && env.maxTouchPoints > 1);
  const mobileOrTabletUa =
    isIOS ||
    /android|webos|blackberry|iemobile|opera mini|mobile|tablet|silk|kindle/.test(
      ua
    );
  // Tablet sem marca no UA (ex.: modo desktop do navegador): ponteiro
  // primário grosso + largura de tablet. Laptop com tela sensível ao
  // toque tem ponteiro fino primário e fica de fora.
  const touchTablet =
    env.coarsePointer &&
    env.maxTouchPoints > 0 &&
    env.viewportWidth <= 1180;
  return {
    isStandalone,
    isIOS,
    isMobileOrTablet: mobileOrTabletUa || touchTablet,
  };
}

function readEnvironment(): InstallEnvironment {
  if (typeof window === 'undefined') {
    return { isStandalone: false, isIOS: false, isMobileOrTablet: false };
  }
  return detectInstallEnvironment({
    userAgent: window.navigator.userAgent,
    platform: window.navigator.platform,
    maxTouchPoints: window.navigator.maxTouchPoints,
    standaloneDisplayMode: window.matchMedia(
      '(display-mode: standalone)'
    ).matches,
    navigatorStandalone: (
      window.navigator as unknown as { standalone?: boolean }
    ).standalone,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    viewportWidth: window.innerWidth,
  });
}

export function usePWAInstall() {
  const [environment, setEnvironment] = useState<InstallEnvironment>(() =>
    readEnvironment()
  );
  const [, setVersion] = useState(0);

  useEffect(() => {
    ensureGlobalListeners();
    // Relê no mount: mocks/rotação/modo standalone podem ter mudado
    // entre a importação do módulo e a montagem.
    const current = readEnvironment();
    setEnvironment(current);
    if (current.isStandalone) {
      // Rodando instalado: registra para o convite nunca aparecer
      // depois numa aba do navegador neste aparelho.
      markAppInstalled();
    }
    const notify = () => setVersion((v) => v + 1);
    subscribers.add(notify);
    return () => {
      subscribers.delete(notify);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    const promptEvent = deferredPrompt;
    // O prompt é de uso único: limpa em qualquer desfecho.
    deferredPrompt = null;
    notifySubscribers();
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        installedByEvent = true;
        markAppInstalled();
        notifySubscribers();
        return true;
      }
    } catch {
      // Prompt dispensado/indisponível: sem erro para o usuário.
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: environment.isStandalone || installedByEvent,
    isIOS: environment.isIOS,
    isMobileOrTablet: environment.isMobileOrTablet,
    /** Compatibilidade: agora inclui tablet, não só celular. */
    isMobile: environment.isMobileOrTablet,
    install,
  };
}

/** Só para testes: o estado global vazaria entre casos. */
export function resetPWAInstallStateForTests(): void {
  deferredPrompt = null;
  installedByEvent = false;
  notifySubscribers();
}
