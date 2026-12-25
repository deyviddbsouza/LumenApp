import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, PlusSquare, Share, X } from 'lucide-react';
import { Button, IconButton } from './ui/Button';
import { ModalPortal } from './ModalPortal';
import { useModalA11y } from './useModalA11y';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  hasInstalledApp,
  markInstallInviteDismissed,
  shouldShowInstallInvite,
  wasInstallInviteDismissedRecently,
} from '../utils/installInvite';

/**
 * Convite forte de instalação na primeira visita em celular/tablet.
 *
 * Momento escolhido para não atropelar ninguém: só depois de entrar,
 * na Principal, com alguns segundos de tela e nenhum modal aberto
 * (quem controla é o `enabled` do App). Nada no carrossel, no login,
 * na recuperação de senha ou na confirmação de e-mail — nesses
 * fluxos a pessoa tem outra tarefa. Também não bloqueia o site:
 * "Agora não", X, Esc e toque fora fecham e a recusa vale 30 dias.
 *
 * Android/Chrome: o botão dispara o prompt nativo capturado.
 * iOS/iPadOS: não existe prompt programático, então o botão revela
 * o passo a passo Compartilhar → Adicionar à Tela de Início.
 */
export const InstallInvite: React.FC<{
  enabled: boolean;
  /** Espera na Principal antes de convidar (testes injetam 0). */
  delayMs?: number;
}> = ({ enabled, delayMs = 4000 }) => {
  const { isInstallable, isInstalled, isIOS, isMobileOrTablet, install } =
    usePWAInstall();
  const [visible, setVisible] = useState(false);
  const [showIOSSteps, setShowIOSSteps] = useState(false);
  const [installing, setInstalling] = useState(false);
  // Instante em que a Principal ficou "livre" (enabled): o prompt
  // nativo pode chegar depois disso sem reiniciar a espera inteira.
  const enabledSinceRef = useRef<number | null>(null);

  const eligible = shouldShowInstallInvite({
    isMobileOrTablet,
    isInstalled,
    isIOS,
    isInstallable,
    dismissedRecently: wasInstallInviteDismissedRecently(),
    hasInstalled: hasInstalledApp(),
  });

  useEffect(() => {
    if (!enabled) {
      enabledSinceRef.current = null;
      return;
    }
    if (enabledSinceRef.current === null) {
      enabledSinceRef.current = Date.now();
    }
    if (!eligible || visible) return;
    const elapsed = Date.now() - enabledSinceRef.current;
    const remaining = Math.max(0, delayMs - elapsed);
    const timer = window.setTimeout(() => {
      // Aba oculta não recebe convite: ele espera a próxima vez em
      // que a Principal estiver livre e visível.
      if (document.visibilityState === 'visible') {
        setVisible(true);
      }
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [enabled, eligible, visible, delayMs]);

  // Instalou (ou entrou em standalone) com o convite aberto: some.
  useEffect(() => {
    if (isInstalled) setVisible(false);
  }, [isInstalled]);

  const dismiss = useCallback(() => {
    markInstallInviteDismissed();
    setVisible(false);
    setShowIOSSteps(false);
  }, []);

  // Sem camada de histórico: o convite aparece sozinho, empurrar
  // entrada prenderia o botão voltar sem o usuário abrir nada.
  const sheetRef = useModalA11y<HTMLDivElement>(visible, dismiss, {
    historyBack: false,
  });

  if (!visible) return null;

  const handleInstall = async () => {
    if (isIOS) {
      if (showIOSSteps) {
        // Já viu o caminho: fechar conta como "agora não" (30 dias);
        // o botão manual de instalar continua no app.
        dismiss();
      } else {
        setShowIOSSteps(true);
      }
      return;
    }
    setInstalling(true);
    const accepted = await install();
    setInstalling(false);
    if (accepted) {
      setVisible(false);
    } else {
      // Recusou também no prompt nativo: não importuna por 30 dias.
      dismiss();
    }
  };

  return (
    <ModalPortal>
      <div
        className="lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-invite-title"
        aria-describedby="install-invite-benefit"
        onClick={(event) => {
          if (event.target === event.currentTarget) dismiss();
        }}
      >
        <div
          ref={sheetRef}
          className="lumen-modal-card animate-sheet-in w-full min-w-0 max-w-md rounded-card border border-border bg-card shadow-sheet overflow-x-hidden"
        >
          <div className="lumen-modal-header flex items-start justify-between gap-3 border-b border-border-subtle">
            <div className="flex min-w-0 items-center gap-3">
              <img
                src="/pwa-192x192.png"
                alt=""
                className="h-14 w-14 shrink-0 rounded-control border border-border"
              />
              <div className="min-w-0">
                <h2
                  id="install-invite-title"
                  className="font-display text-lg font-bold leading-snug text-ink"
                >
                  Tenha o Lumen como app
                </h2>
                <p className="text-xs text-ink-faint">
                  {isIOS
                    ? 'Na tela inicial do seu aparelho'
                    : 'Instale neste aparelho em segundos'}
                </p>
              </div>
            </div>
            <IconButton
              shape="rounded"
              type="button"
              onClick={dismiss}
              aria-label="Fechar convite de instalação"
              className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>

          <div className="lumen-modal-scroll space-y-4">
            <p
              id="install-invite-benefit"
              className="text-sm leading-relaxed text-ink-strong"
            >
              Abre direto da tela inicial, em tela cheia e sem a barra do
              navegador — sem baixar nada da loja. Suas contas e
              lançamentos continuam os mesmos.
            </p>

            {isIOS && showIOSSteps && (
              <div className="rounded-control border border-border-subtle bg-surface-subtle p-4">
                <ol className="space-y-2.5 text-sm leading-relaxed text-ink-strong">
                  <li className="flex items-start gap-2">
                    <span className="font-numbers font-bold text-ink">1.</span>
                    <span>
                      Toque em{' '}
                      <strong className="inline-flex items-center gap-1 text-ink">
                        Compartilhar{' '}
                        <Share className="h-4 w-4" aria-hidden="true" />
                      </strong>{' '}
                      na barra do navegador.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-numbers font-bold text-ink">2.</span>
                    <span>
                      Toque em{' '}
                      <strong className="inline-flex items-center gap-1 text-ink">
                        Adicionar à Tela de Início{' '}
                        <PlusSquare className="h-4 w-4" aria-hidden="true" />
                      </strong>
                      .
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-numbers font-bold text-ink">3.</span>
                    <span>
                      Confirme em <strong className="text-ink">Adicionar</strong>{' '}
                      e abra o Lumen pelo ícone novo.
                    </span>
                  </li>
                </ol>
              </div>
            )}
          </div>

          <div className="lumen-modal-footer flex flex-col gap-2">
            <Button
              variant="primary"
              size="lg"
              type="button"
              onClick={handleInstall}
              disabled={installing}
              className="w-full"
            >
              {!isIOS && (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              {isIOS && showIOSSteps
                ? 'Entendi'
                : isIOS
                  ? 'Adicionar à Tela de Início'
                  : 'Instalar'}
            </Button>
            <Button
              variant="ghost"
              size="md"
              type="button"
              onClick={dismiss}
              className="w-full text-ink-muted-soft"
            >
              Agora não
            </Button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
