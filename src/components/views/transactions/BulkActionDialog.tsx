// Diálogo de confirmação da ação em lote (contagem, total, bloqueio
// e nova categoria ao recategorizar). Extraído de TransactionsView
// sem mudança visual/comportamento.
import React from 'react';
import { Button } from '../../ui/Button';
import { ModalPortal } from '../../ModalPortal';
import { useModalA11y } from '../../useModalA11y';
import { formatBRL } from '../../../utils/formatters';
import type { BulkAction, BulkPlan } from '../../../utils/transactionsList';

export interface BulkActionDialogProps {
  bulkDialog: BulkAction;
  bulkPlan: BulkPlan;
  selectedCount: number;
  bulkCategory: string;
  setBulkCategory: (value: string) => void;
  categoryNames: string[];
  mask: (formatted: string) => string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export const BulkActionDialog: React.FC<BulkActionDialogProps> = ({
  bulkDialog,
  bulkPlan,
  selectedCount,
  bulkCategory,
  setBulkCategory,
  categoryNames,
  mask,
  onCancel,
  onConfirm,
}) => {
  const dialogRef = useModalA11y<HTMLDivElement>(true, onCancel);
  return (
    <>
        <ModalPortal>
          <div
            className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-action-title"
          >
            <div
              ref={dialogRef}
              className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet"
            >
              <h2 id="bulk-action-title" className="text-base font-bold text-ink">
                {bulkDialog === 'delete'
                  ? 'Excluir lançamentos selecionados?'
                  : bulkDialog === 'recategorize'
                    ? 'Recategorizar selecionados'
                    : bulkDialog === 'paid'
                      ? 'Marcar como pagos?'
                      : 'Marcar como pendentes?'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                {selectedCount} lançamento(s), total de{' '}
                <span className="font-numbers font-semibold text-ink">
                  {mask(formatBRL(bulkPlan.totalCents))}
                </span>
                .
                {bulkDialog === 'delete' &&
                  ' Dá para desfazer logo depois.'}
              </p>
              {bulkPlan.blockedReason && (
                <p role="alert" className="mt-2 text-sm font-medium text-danger-text">
                  {bulkPlan.blockedReason}
                </p>
              )}
              {bulkDialog === 'recategorize' && !bulkPlan.blockedReason && (
                <select
                  aria-label="Nova categoria"
                  value={bulkCategory}
                  onChange={(e) => setBulkCategory(e.target.value)}
                  className="mt-3 min-h-[44px] w-full rounded-control border border-border bg-surface-subtle px-3 py-2 text-sm font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                >
                  {categoryNames.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button variant="secondary" size="md" type="button"
                  onClick={onCancel}
                >
                  Cancelar
                </Button>
                <Button size="md" type="button"
                  disabled={
                    Boolean(bulkPlan.blockedReason) ||
                    (bulkDialog === 'recategorize' && !bulkCategory)
                  }
                  onClick={() => void onConfirm()}
                  className={bulkDialog === 'delete' ? 'bg-danger text-on-solid' : undefined}
                >
                  Confirmar
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
    </>
  );
};
