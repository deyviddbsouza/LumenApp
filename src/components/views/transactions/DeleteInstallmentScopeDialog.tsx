// Diálogo de escopo ao excluir parcela de grupo (só esta / esta e
// futuras / todas). Extraído de TransactionsView sem mudança
// visual/comportamento.
import React from 'react';
import { Button } from '../../ui/Button';
import { ModalPortal } from '../../ModalPortal';
import { useModalA11y } from '../../useModalA11y';
import type { Transaction } from '../../../types/lumen';
import type { InstallmentScope } from '../../../utils/installments';

export interface DeleteInstallmentScopeDialogProps {
  transaction: Transaction;
  groupSize: number;
  onCancel: () => void;
  onDelete: (scope: InstallmentScope) => void;
}

export const DeleteInstallmentScopeDialog: React.FC<
  DeleteInstallmentScopeDialogProps
> = ({ transaction: deleteScopeTx, groupSize, onCancel, onDelete }) => {
  const dialogRef = useModalA11y<HTMLDivElement>(true, onCancel);
  return (
    <>
        <ModalPortal>
          <div
            className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-scope-title"
          >
            <div
              ref={dialogRef}
              className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet"
            >
              <h2
                id="delete-scope-title"
                className="text-base font-bold text-ink"
              >
                Excluir parcela {deleteScopeTx.installmentCurrent ?? 1}/
                {deleteScopeTx.installmentTotal} de {deleteScopeTx.title}?
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                Esta compra tem{' '}
                {groupSize}{' '}
                parcelas lançadas. Escolha o alcance — dá para desfazer
                logo depois.
              </p>
              <div className="mt-4 grid gap-2">
                {(
                  [
                    ['single', 'Só esta parcela'],
                    ['future', 'Esta e as futuras'],
                    ['all', 'Todas as parcelas'],
                  ] as Array<[InstallmentScope, string]>
                ).map(([scope, label]) => (
                  <Button
                    key={scope}
                    variant="secondary"
                    size="md"
                    type="button"
                    className="justify-start text-danger-text"
onClick={() => onDelete(scope)}
                  >
                    {label}
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  size="md"
                  type="button"
                  onClick={onCancel}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
    </>
  );
};
