// Barra de seleção em lote de Transações: contagem/total e ações
// (pagas, pendentes, recategorizar, excluir). Extraída de
// TransactionsView sem mudança visual/comportamento.
import React from 'react';
import { Button } from '../../ui/Button';
import { formatBRL } from '../../../utils/formatters';
import type { BulkAction } from '../../../utils/transactionsList';

export interface BulkSelectionBarProps {
  selectedCount: number;
  selectedTotalCents: number;
  mask: (formatted: string) => string;
  onSelectVisible: () => void;
  onOpenBulkDialog: (action: BulkAction) => void;
}

export const BulkSelectionBar: React.FC<BulkSelectionBarProps> = ({
  selectedCount,
  selectedTotalCents,
  mask,
  onSelectVisible,
  onOpenBulkDialog,
}) => {
  return (
    <>
        <div className="lumen-card rounded-panel bg-card shadow-card p-3.5 flex flex-col gap-2.5">
          <p className="text-sm font-semibold text-ink" aria-live="polite">
            {selectedCount === 0
              ? 'Toque nos lançamentos para selecionar'
              : `${selectedCount} selecionado(s) · ${mask(
formatBRL(selectedTotalCents)
                )}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" type="button"
onClick={onSelectVisible}
            >
              Selecionar visíveis
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedCount === 0}
              onClick={() => onOpenBulkDialog('paid')}
            >
              Marcar pagas
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedCount === 0}
              onClick={() => onOpenBulkDialog('pending')}
            >
              Marcar pendentes
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedCount === 0}
onClick={() => onOpenBulkDialog('recategorize')}
            >
              Recategorizar
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedCount === 0}
              onClick={() => onOpenBulkDialog('delete')}
              className="text-danger-text"
            >
              Excluir
            </Button>
          </div>
        </div>
    </>
  );
};
