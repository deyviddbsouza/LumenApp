import React, { useCallback, useState } from 'react';
import {
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useModalA11y } from './useModalA11y';
import { ModalPortal } from './ModalPortal';

interface PWAInstallButtonProps {
  variant?: 'topbar' | 'sidebar' | 'auth';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'topbar',
}) => {
  const { isInstallable, isInstalled, isIOS, isMobile, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const closeGuide = useCallback(() => setShowGuide(false), []);
  const guideRef = useModalA11y<HTMLDivElement>(showGuide, closeGuide);

  if (isInstalled) {
    return null;
  }

  // On desktop non-installable contexts, hide in topbar to avoid clutter,
  // but keep accessible in sidebar and auth screen.
  if (variant === 'topbar' && !isInstallable && !isIOS && !isMobile) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'topbar' && (
        <button
          type="button"
          onClick={handleClick}
          title="Adicionar Lumen à Tela de Início"
          className="hidden min-[400px]:inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] min-h-[38px] min-w-[38px] sm:min-w-0 px-2.5 py-2 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer shrink-0"
        >
          {isInstallable ? (
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">
            {isInstallable ? 'Instalar app' : 'Tela inicial'}
          </span>
        </button>
      )}

      {variant === 'sidebar' && (
        <button
          type="button"
          onClick={handleClick}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950 transition-colors cursor-pointer"
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Adicionar à Tela de Início</span>
        </button>
      )}

      {variant === 'auth' && (
        <button
          type="button"
          onClick={handleClick}
          className="mt-3 inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-950"
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {isInstallable
              ? 'Instalar Lumen no celular'
              : 'Adicionar à Tela de Início do celular'}
          </span>
        </button>
      )}

      {showGuide && (
        <ModalPortal>
        <div
          className="lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#020617]/60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div ref={guideRef} className="w-full min-w-0 max-w-md lumen-modal-card rounded-2xl border border-[#E2E8F0] bg-white p-4 sm:p-6 shadow-2xl max-h-[90dvh] overflow-y-auto overflow-x-hidden">
            <div className="lumen-modal-header flex items-start justify-between gap-3 border-b border-[#F1F5F9]">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Ícone Lumen"
                  className="h-11 w-11 rounded-xl border border-[#E2E8F0] shrink-0"
                />
                <div>
                  <h3
                    id="pwa-guide-title"
                    className="font-display text-base font-bold text-[#0F172A]"
                  >
                    Adicionar Lumen à Tela de Início
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Use em tela cheia no celular como um app instalado
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar instruções"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="lumen-modal-scroll space-y-4 text-xs text-[#1E293B]">
              {isIOS || !isMobile ? (
                <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-4 space-y-2.5">
                  <p className="font-bold text-[#0F172A]">
                    No iPhone / iPad (Safari):
                  </p>
                  <ol className="space-y-2 leading-relaxed">
                    <li className="flex items-start gap-2">
                      <span className="font-numbers font-bold text-[#0F172A]">1.</span>
                      <span>
                        Toque no botão{' '}
                        <strong className="inline-flex items-center gap-1 text-[#0F172A]">
                          Compartilhar{' '}
                          <Share className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
                        </strong>{' '}
                        na barra do navegador.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="font-numbers font-bold text-[#0F172A]">2.</span>
                      <span>
                        Role as opções e toque em{' '}
                        <strong className="inline-flex items-center gap-1 text-[#0F172A]">
                          Adicionar à Tela de Início{' '}
                          <PlusSquare className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
                        </strong>
                        .
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="font-numbers font-bold text-[#0F172A]">3.</span>
                      <span>
                        Toque em <strong>Adicionar</strong> no canto superior para fixar o ícone da Lumen.
                      </span>
                    </li>
                  </ol>
                </div>
              ) : null}

              {!isIOS && (
                <div className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-4 space-y-2.5">
                  <p className="font-bold text-[#0F172A]">
                    No Android (Chrome / Edge):
                  </p>
                  <ol className="space-y-2 leading-relaxed">
                    <li className="flex items-start gap-2">
                      <span className="font-numbers font-bold text-[#0F172A]">1.</span>
                      <span>
                        Toque no menu{' '}
                        <strong className="inline-flex items-center gap-0.5 text-[#0F172A]">
                          <MoreVertical className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
                        </strong>{' '}
                        ou em <strong>Compartilhar</strong> no navegador.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="font-numbers font-bold text-[#0F172A]">2.</span>
                      <span>
                        Escolha <strong>Adicionar à tela inicial</strong> ou{' '}
                        <strong>Instalar aplicativo</strong>.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="font-numbers font-bold text-[#0F172A]">3.</span>
                      <span>
                        Confirme em <strong>Instalar</strong> para abrir a Lumen em tela cheia.
                      </span>
                    </li>
                  </ol>
                </div>
              )}
            </div>

            <div className="lumen-modal-footer flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full rounded-lg bg-[#0F172A] hover:bg-[#1E293B] py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </>
  );
};
