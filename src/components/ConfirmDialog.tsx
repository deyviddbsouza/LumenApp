import { Button, IconButton } from './ui/Button';
import React from 'react';
import { TriangleAlert, X } from 'lucide-react';
import { useModalA11y } from './useModalA11y';
import { ModalPortal } from './ModalPortal';

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void | Promise<void>;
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

  if (!request) return null;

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
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-tint text-danger-text-bright">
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
        </div>

        <div className="lumen-modal-footer flex gap-2">
          <Button variant="secondary" size="md"
            type="button"
            data-autofocus
            onClick={onCancel}
            className="flex-1 text-ink-strong"
          >
            Cancelar
          </Button>
          <button
            type="button"
            onClick={() => {
              const action = request.onConfirm;
              onClose();
              void action();
            }}
            className="flex-1 min-h-[44px] rounded-full bg-danger hover:bg-danger-strong px-4 py-2.5 text-sm font-bold text-on-solid transition-colors cursor-pointer"
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
