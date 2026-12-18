// Editor de divisão em categorias do lançamento (toggle + partes com
// soma ao vivo). Extraído de TransactionModal sem mudança
// visual/comportamento; o estado continua no modal.
import React from 'react';
import { X } from 'lucide-react';
import { IconButton } from '../ui/Button';
import {
  formatCentsToInput,
  formatCurrencyInputLive,
  parseBRLInputToCents,
} from '../../utils/formatters';

export interface SplitRow {
  category: string;
  amountInput: string;
}

export interface SplitEditorProps {
  splitEnabled: boolean;
  setSplitEnabled: (enabled: boolean) => void;
  splitRows: SplitRow[];
  setSplitRows: React.Dispatch<React.SetStateAction<SplitRow[]>>;
  categories: string[];
  category: string;
  amountInput: string;
}

export const SplitEditor: React.FC<SplitEditorProps> = ({
  splitEnabled,
  setSplitEnabled,
  splitRows,
  setSplitRows,
  categories,
  category,
  amountInput,
}) => {
  return (
    <>
              <div className="sm:col-span-2 rounded-card border border-border-subtle bg-surface-subtle p-3">
                <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-semibold text-ink-strong cursor-pointer">
                  <input
                    type="checkbox"
                    checked={splitEnabled}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setSplitEnabled(enabled);
                      if (enabled && splitRows.length === 0) {
                        setSplitRows([
                          { category, amountInput },
                          {
                            category:
                              categories.find((c) => c !== category) ??
                              category,
                            amountInput: '',
                          },
                        ]);
                      }
                    }}
                    className="rounded border-border accent-accent-border h-4 w-4"
                  />
                  <span>Dividir em categorias</span>
                </label>
                {splitEnabled && (
                  <div className="mt-2 grid gap-2">
                    {splitRows.map((row, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <select
                          aria-label={`Categoria da parte ${index + 1}`}
                          value={row.category}
                          onChange={(e) =>
                            setSplitRows((prev) =>
                              prev.map((r, i) =>
                                i === index
                                  ? { ...r, category: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="min-h-[44px] min-w-0 flex-1 rounded-control border border-border bg-card px-2.5 py-2 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                        >
                          {categories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label={`Valor da parte ${index + 1}`}
                          enterKeyHint="next"
                          type="text"
                          inputMode="decimal"
                          value={row.amountInput}
                          onChange={(e) =>
                            setSplitRows((prev) =>
                              prev.map((r, i) =>
                                i === index
                                  ? {
                                      ...r,
                                      amountInput: formatCurrencyInputLive(
                                        e.target.value
                                      ),
                                    }
                                  : r
                              )
                            )
                          }
                          placeholder="0,00"
                          className="min-h-[44px] w-28 shrink-0 rounded-control border border-border bg-card px-2.5 py-2 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                        />
                        {splitRows.length > 2 && (
                          <IconButton
                            type="button"
                            aria-label={`Remover parte ${index + 1}`}
                            onClick={() =>
                              setSplitRows((prev) =>
                                prev.filter((_, i) => i !== index)
                              )
                            }
                            className="text-ink-muted hover:text-ink-hover"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                        )}
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={splitRows.length >= 10}
                        onClick={() =>
                          setSplitRows((prev) => [
                            ...prev,
                            {
                              category:
                                categories.find(
                                  (c) => !prev.some((r) => r.category === c)
                                ) ?? category,
                              amountInput: '',
                            },
                          ])
                        }
                        className="inline-flex min-h-[44px] items-center rounded-control px-2 text-xs font-semibold text-accent-text-deep cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring disabled:opacity-50"
                      >
                        + Adicionar parte
                      </button>
                      <p className="text-xs text-ink-muted" aria-live="polite">
                        Partes:{' '}
                        <span className="font-numbers font-semibold text-ink">
                          {formatCentsToInput(
                            splitRows.reduce(
                              (sum, row) =>
                                sum +
                                (parseBRLInputToCents(row.amountInput) ?? 0),
                              0
                            )
                          )}
                        </span>{' '}
                        de{' '}
                        <span className="font-numbers font-semibold text-ink">
                          {amountInput || '0,00'}
                        </span>
                      </p>
                    </div>
                  </div>
                )}
              </div>
    </>
  );
};
