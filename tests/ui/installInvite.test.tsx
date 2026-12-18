/**
 * Interface: convite forte de instalação PWA na primeira visita em
 * celular/tablet. Forçar não dá (o sistema sempre confirma; no iOS
 * nem há prompt programático): o convite aparece depois de entrar,
 * na Principal, sem bloquear o site — "Agora não" vale 30 dias e
 * instalado nunca mais é convidado.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InstallInvite } from '../../src/components/InstallInvite';
import { detectInstallEnvironment } from '../../src/hooks/usePWAInstall';
import {
  INSTALL_INVITE_DISMISSED_KEY,
  INSTALL_INVITE_INSTALLED_KEY,
  shouldShowInstallInvite,
  wasInstallInviteDismissedRecently,
} from '../../src/utils/installInvite';

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const originalMatchMedia = window.matchMedia;
const originalUserAgent = window.navigator.userAgent;
const originalPlatform = window.navigator.platform;
const originalMaxTouchPoints = window.navigator.maxTouchPoints;

function setNavigator(userAgent: string, platform: string, maxTouchPoints: number) {
  Object.defineProperty(window.navigator, 'userAgent', {
    value: userAgent,
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'platform', {
    value: platform,
    configurable: true,
  });
  Object.defineProperty(window.navigator, 'maxTouchPoints', {
    value: maxTouchPoints,
    configurable: true,
  });
}

function setStandalone(standalone: boolean) {
  window.matchMedia = ((query: string) =>
    ({
      matches:
        query.includes('display-mode: standalone')
          ? standalone
          : query.includes('pointer: fine'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList) as typeof window.matchMedia;
}

function dispatchInstallPrompt(outcome: 'accepted' | 'dismissed') {
  const calls = { prompt: 0 };
  const event = new Event('beforeinstallprompt', { cancelable: true });
  Object.assign(event, {
    prompt: async () => {
      calls.prompt += 1;
    },
    userChoice: Promise.resolve({ outcome, platform: 'web' }),
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return { calls, event };
}

beforeEach(() => {
  setStandalone(false);
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  setNavigator(originalUserAgent, originalPlatform, originalMaxTouchPoints);
});

describe('regra de exibição do convite (unidade)', () => {
  const base = {
    isMobileOrTablet: true,
    isInstalled: false,
    isIOS: false,
    isInstallable: true,
    dismissedRecently: false,
    hasInstalled: false,
  };

  test('celular/tablet com prompt nativo ou iOS: convida', () => {
    expect(shouldShowInstallInvite(base)).toBe(true);
    expect(
      shouldShowInstallInvite({ ...base, isIOS: true, isInstallable: false })
    ).toBe(true);
  });

  test('desktop, instalado, recusado ou sem prompt fora do iOS: não convida', () => {
    expect(shouldShowInstallInvite({ ...base, isMobileOrTablet: false })).toBe(false);
    expect(shouldShowInstallInvite({ ...base, isInstalled: true })).toBe(false);
    expect(shouldShowInstallInvite({ ...base, hasInstalled: true })).toBe(false);
    expect(shouldShowInstallInvite({ ...base, dismissedRecently: true })).toBe(false);
    expect(shouldShowInstallInvite({ ...base, isInstallable: false })).toBe(false);
  });

  test('recusa vale 30 dias; corrompida ou futura não barra', () => {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    window.localStorage.setItem(
      INSTALL_INVITE_DISMISSED_KEY,
      String(now - 29 * day)
    );
    expect(wasInstallInviteDismissedRecently(now)).toBe(true);
    window.localStorage.setItem(
      INSTALL_INVITE_DISMISSED_KEY,
      String(now - 31 * day)
    );
    expect(wasInstallInviteDismissedRecently(now)).toBe(false);
    window.localStorage.setItem(INSTALL_INVITE_DISMISSED_KEY, 'ontem');
    expect(wasInstallInviteDismissedRecently(now)).toBe(false);
    window.localStorage.setItem(
      INSTALL_INVITE_DISMISSED_KEY,
      String(now + day)
    );
    expect(wasInstallInviteDismissedRecently(now)).toBe(false);
  });

  test('detecção: iPad como MacIntel, tablet Android e desktop com toque', () => {
    const env = {
      userAgent: '',
      platform: '',
      maxTouchPoints: 0,
      standaloneDisplayMode: false,
      coarsePointer: false,
      viewportWidth: 1440,
    };
    expect(
      detectInstallEnvironment({
        ...env,
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
        coarsePointer: true,
        viewportWidth: 1180,
      })
    ).toMatchObject({ isIOS: true, isMobileOrTablet: true });
    expect(
      detectInstallEnvironment({
        ...env,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
        coarsePointer: true,
        viewportWidth: 1280,
      }).isMobileOrTablet
    ).toBe(true);
    // Laptop com tela sensível ao toque: ponteiro fino, sem convite.
    expect(
      detectInstallEnvironment({
        ...env,
        userAgent: DESKTOP_UA,
        platform: 'Win32',
        maxTouchPoints: 10,
      }).isMobileOrTablet
    ).toBe(false);
  });
});

describe('convite de instalação (interface)', () => {
  test('Android: Instalar dispara o prompt nativo capturado e aceito fecha para sempre', async () => {
    setNavigator(ANDROID_UA, 'Linux armv8l', 5);
    render(<InstallInvite enabled delayMs={0} />);
    const { calls, event } = dispatchInstallPrompt('accepted');
    // O mini-infobar do Chrome é segurado: quem convida é o Lumen.
    expect(event.defaultPrevented).toBe(true);

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Tenha o Lumen como app');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.prompt).toBe(1);
    expect(window.localStorage.getItem(INSTALL_INVITE_INSTALLED_KEY)).toBe('1');
  });

  test('Android: recusar no prompt nativo fecha e lembra por 30 dias', async () => {
    setNavigator(ANDROID_UA, 'Linux armv8l', 5);
    render(<InstallInvite enabled delayMs={0} />);
    dispatchInstallPrompt('dismissed');
    await screen.findByRole('dialog');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Instalar' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      window.localStorage.getItem(INSTALL_INVITE_DISMISSED_KEY)
    ).not.toBeNull();
  });

  test('"Agora não" fecha, lembra a recusa e não reaparece ao remontar', async () => {
    setNavigator(IPHONE_UA, 'iPhone', 5);
    const first = render(<InstallInvite enabled delayMs={0} />);
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Agora não' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(wasInstallInviteDismissedRecently()).toBe(true);

    first.unmount();
    render(<InstallInvite enabled delayMs={0} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('iOS: botão revela Compartilhar → Adicionar à Tela de Início', async () => {
    setNavigator(IPHONE_UA, 'iPhone', 5);
    render(<InstallInvite enabled delayMs={0} />);
    await screen.findByRole('dialog');
    expect(screen.queryByText(/na barra do navegador/)).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'Adicionar à Tela de Início' })
    );
    expect(screen.getByText(/na barra do navegador/)).toBeTruthy();
    expect(screen.getByText(/abra o Lumen pelo ícone novo/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Entendi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(wasInstallInviteDismissedRecently()).toBe(true);
  });

  test('recusa de mais de 30 dias: convite pode voltar', async () => {
    setNavigator(IPHONE_UA, 'iPhone', 5);
    window.localStorage.setItem(
      INSTALL_INVITE_DISMISSED_KEY,
      String(Date.now() - 31 * 24 * 60 * 60 * 1000)
    );
    render(<InstallInvite enabled delayMs={0} />);
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  test('desktop nunca recebe o convite, mesmo com prompt nativo', async () => {
    setNavigator(DESKTOP_UA, 'Win32', 0);
    render(<InstallInvite enabled delayMs={0} />);
    dispatchInstallPrompt('accepted');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('já instalado (standalone): sem convite e registro permanente', async () => {
    setNavigator(IPHONE_UA, 'iPhone', 5);
    setStandalone(true);
    render(<InstallInvite enabled delayMs={0} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.localStorage.getItem(INSTALL_INVITE_INSTALLED_KEY)).toBe('1');
  });

  test('momento errado (enabled=false): não atropela outra tela/modal', async () => {
    setNavigator(IPHONE_UA, 'iPhone', 5);
    render(<InstallInvite enabled={false} delayMs={0} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('Esc fecha e conta como recusa', async () => {
    setNavigator(IPHONE_UA, 'iPhone', 5);
    render(<InstallInvite enabled delayMs={0} />);
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(wasInstallInviteDismissedRecently()).toBe(true);
  });

  test('appinstalled com o convite aberto fecha e nunca mais convida', async () => {
    setNavigator(ANDROID_UA, 'Linux armv8l', 5);
    render(<InstallInvite enabled delayMs={0} />);
    dispatchInstallPrompt('accepted');
    await screen.findByRole('dialog');

    act(() => {
      window.dispatchEvent(new Event('appinstalled'));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(window.localStorage.getItem(INSTALL_INVITE_INSTALLED_KEY)).toBe('1');
  });
});
