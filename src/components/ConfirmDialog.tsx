import { Button, IconButton } from './ui/Button';
import {
  CapsLockWarning,
  joinDescribedBy,
  useCapsLockWarning,
} from './ui/CapsLockWarning';
import React, { useEffect, useRef, useState } from 'react';
import { KeyRound, TriangleAlert, X } from 'lucide-react';
import { useModalA11y } from './useModalA11y';
import { ModalPortal } from './ModalPortal';

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  /** Rótulo do botão que volta sem confirmar (padrão: "Cancelar"). */
  cancelLabel?: string;
  /**
   * 'danger' (padrão): ação destrutiva, ícone/botão vermelhos.
   * 'warning': aviso reversível (ex.: descartar alterações não
   * salvas), ícone âmbar e botão primário da identidade.
   */
  tone?: 'danger' | 'warning';
  /**
   * Ação destrutiva irreversível (ex.: limpar todos os dados): exige
   * reautenticação — o modal ganha o campo "Senha atual", passa a
   * senha ao onConfirm e só fecha se ele resolver; erro (senha
   * errada) aparece junto do campo, sem fechar nem apagar o digitado.
   */
  requiresPassword?: boolean;
  onConfirm: (currentPassword?: string) => void | Promise<void>;
}

interface ConfirmDialogProps {
  request: ConfirmRequest | null;
  /** User cancelled (Cancelar, X or Escape). */
  onCancel: () => void;
  /** Just close the dialog after confirming (no cancel semantics). */
  onClose: () => void;
}

/**
 * Confirmation modal for destructive actions, in the Lumen identity
 * (off-white/slate/amber). Replaces window.confirm.
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  request,
  onCancel,
  onClose,
}) => {
  const containerRef = useModalA11y<HTMLDivElement>(Boolean(request), onCancel);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const caps = useCapsLockWarning('confirm-dialog-password');

  // Cada abertura começa limpa: senha de uma tentativa anterior (ou de
  // outro modal) nunca fica esperando no campo.
  useEffect(() => {
    if (request) {
      setPassword('');
      setPasswordError(null);
      setSubmitting(false);
      caps.onBlur();
    }
  }, [request]);

  if (!request) return null;

  const handleConfirm = async () => {
    if (submitting) return;
    if (!request.requiresPassword) {
      const action = request.onConfirm;
      onClose();
      void action();
      return;
    }
    if (!password) {
      setPasswordError('Informe sua senha atual para continuar.');
      passwordRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setPasswordError(null);
    try {
      await request.onConfirm(password);
      setPassword('');
      onClose();
    } catch (err) {
      // Senha errada (403) ou falha: erro junto do campo, modal aberto,
      // senha digitada continua aqui para corrigir.
      setPasswordError(
        err instanceof Error && err.message
          ? err.message
          : 'Não foi possível concluir. Tente de novo.'
      );
      passwordRef.current?.focus();
      passwordRef.current?.select();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
    >
      <div
        ref={containerRef}
        className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden"
      >
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                request.tone === 'warning'
                  ? 'bg-accent-tint text-accent-text-strong'
                  : 'bg-danger-tint text-danger-text-bright'
              }`}
            >
              <TriangleAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <h2
              id="confirm-dialog-title"
              className="font-display text-base sm:text-lg font-bold text-ink break-words"
            >
              {request.title}
            </h2>
          </div>
          <IconButton
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Fechar"
            className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <div className="lumen-modal-scroll">
          <p
            id="confirm-dialog-description"
            className="text-sm leading-relaxed text-ink-muted"
          >
            {request.description}
          </p>

          {request.requiresPassword && (
            <div className="mt-4 space-y-2">
              <label
                htmlFor="confirm-dialog-password"
                className="flex items-center gap-1.5 text-xs font-semibold text-ink-strong"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Senha atual
              </label>
              <p
                id="confirm-dialog-password-hint"
                className="text-xs text-ink-muted"
              >
                Para confirmar que é você, informe sua senha atual.
              </p>
              <input
                ref={passwordRef}
                id="confirm-dialog-password"
                enterKeyHint="done"
                type="password"
                autoComplete="current-password"
                value={password}
                disabled={submitting}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (passwordError) setPasswordError(null);
                }}
                onKeyDown={(e) => {
                  caps.onKeyDown(e);
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleConfirm();
                  }
                }}
                onKeyUp={caps.onKeyUp}
                onBlur={caps.onBlur}
                placeholder="Sua senha atual"
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={joinDescribedBy(
                  'confirm-dialog-password-hint',
                  passwordError ? 'confirm-dialog-password-error' : null,
                  caps.describedById
                )}
                className={`min-h-[44px] w-full rounded-chip border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 ${
                  passwordError
                    ? 'border-danger-border-bright focus:ring-danger-bright/20 focus:border-danger-bright'
                    : 'border-border focus:ring-ring-soft focus:border-border-focus'
                }`}
              />
              <CapsLockWarning id={caps.warningId} active={caps.capsLockOn} />
              {passwordError && (
                <p
                  id="confirm-dialog-password-error"
                  role="alert"
                  className="text-xs font-medium text-danger-text"
                >
                  {passwordError}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="lumen-modal-footer flex gap-2">
          <Button variant="secondary" size="md"
            type="button"
            data-autofocus
            disabled={submitting}
            onClick={onCancel}
            className="flex-1 text-ink-strong"
          >
            {request.cancelLabel ?? 'Cancelar'}
          </Button>
          <Button
            variant={request.tone === 'warning' ? 'primary' : 'danger'}
            size="md"
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="flex-1"
          >
            {submitting ? 'Aguarde...' : request.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
