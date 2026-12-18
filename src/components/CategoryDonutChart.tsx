import { Button } from './ui/Button';
import React, { useMemo, useState } from 'react';
import { PieChart } from 'lucide-react';
import type { Transaction } from '../types/lumen';
import { formatBRL, getCategoryColor } from '../utils/formatters';
import { isBalanceAdjustmentTx } from '../utils/balanceAdjustment';

interface CategoryDonutChartProps {
  transactions: Transaction[];
  onAddExpense: () => void;
  onSelectCategory?: (category: string) => void;
  privacyHidden?: boolean;
}

export const CategoryDonutChart: React.FC<CategoryDonutChartProps> = ({
  transactions,
  onAddExpense,
  onSelectCategory,
  privacyHidden = false,
}) => {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);
  // Toque na fatia seleciona e mostra o tooltip; tocar de novo filtra.
  const [selectedCat, setSelectedCat] = useState<string | null>(null);

  const { slices, totalCents } = useMemo(() => {
    const map = new Map<string, number>();
    let total = 0;

    for (const tx of transactions) {
      if (tx.type !== 'expense' || isBalanceAdjustmentTx(tx)) continue;
      map.set(tx.category, (map.get(tx.category) ?? 0) + tx.amountCents);
      total += tx.amountCents;
    }

    const sorted = Array.from(map.entries())
      .map(([category, amountCents]) => ({
        category,
        amountCents,
        color: getCategoryColor(category),
        ratio: total > 0 ? amountCents / total : 0,
      }))
      .sort((a, b) => b.amountCents - a.amountCents);

    return { slices: sorted, totalCents: total };
  }, [transactions]);

  const radius = 64;
  const strokeWidth = 22;
  const circumference = 2 * Math.PI * radius;

  const activeCat = hoveredCat ?? selectedCat;
  const activeSlice = activeCat
    ? slices.find((s) => s.category === activeCat)
    : undefined;
  // Categoria ativa que saiu dos dados não pode esmaecer o gráfico todo.
  const effectiveHovered = activeSlice ? activeCat : null;
  const selectedSlice = selectedCat
    ? slices.find((s) => s.category === selectedCat)
    : undefined;

  let cumulativeOffset = 0;

  const largestSlice = slices[0];
  const chartSummary = largestSlice
    ? privacyHidden
      ? `Gráfico de rosca das despesas por categoria. Valores ocultos. Maior categoria: ${largestSlice.category}, com ${Math.round(largestSlice.ratio * 100)}% do total.`
      : `Gráfico de rosca das despesas por categoria. Total de ${formatBRL(totalCents)}. Maior categoria: ${largestSlice.category}, com ${formatBRL(largestSlice.amountCents)} (${Math.round(largestSlice.ratio * 100)}% do total).`
    : 'Gráfico de rosca das despesas por categoria, sem despesas neste mês.';

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">
            Despesas por Categoria
          </h2>
          <p className="text-xs text-ink-muted">
            Toque em uma categoria para ver o valor; toque de novo para filtrar
          </p>
        </div>
      </div>

      {slices.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
          <div className="h-12 w-12 rounded-full bg-surface-subtle flex items-center justify-center text-ink-faint mb-3">
            <PieChart className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-ink-strong">
            Sem despesas neste mês
          </p>
          <p className="mt-1 text-xs text-ink-muted max-w-xs">
            Registre uma despesa para visualizar a divisão por categorias.
          </p>
          <Button variant="solid"
            type="button"
            onClick={onAddExpense}
            className="mt-4"
          >
            Lançar despesa
          </Button>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row md:flex-col items-center gap-5 sm:gap-6 my-auto w-full min-w-0">
          {/* Lado a lado só no tablet (card em largura cheia). No lg+ o
              card vive na coluna lateral de 320-400px: rosca em cima,
              legenda em largura total embaixo, senão nome, % e valor
              se sobrepõem (regressão vista em foto no desktop). */}
          {/* Dados do gráfico para leitor de tela (o SVG é decorativo) */}
          <table className="sr-only">
            <caption>
              Despesas por categoria
              {privacyHidden ? ' (valores ocultos)' : `, total de ${formatBRL(totalCents)}`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Categoria</th>
                <th scope="col">Valor</th>
                <th scope="col">Percentual do total</th>
              </tr>
            </thead>
            <tbody>
              {slices.map((slice) => (
                <tr key={slice.category}>
                  <th scope="row">{slice.category}</th>
                  <td>{privacyHidden ? 'Valor oculto' : formatBRL(slice.amountCents)}</td>
                  <td>{Math.round(slice.ratio * 100)}%</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total</th>
                <td>{privacyHidden ? 'Valor oculto' : formatBRL(totalCents)}</td>
                <td>100%</td>
              </tr>
            </tfoot>
          </table>
          <div className="relative w-36 h-36 sm:w-44 sm:h-44 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 180 180" role="img" aria-label={chartSummary} className="w-36 h-36 sm:w-44 sm:h-44 -rotate-90">
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke="#F8FAFC"
                strokeWidth={strokeWidth}
              />
              {slices.map((slice) => {
                const dashLength = slice.ratio * circumference;
                const dashOffset = -cumulativeOffset;
                cumulativeOffset += dashLength;
                const isHighlighted =
                  effectiveHovered === null || effectiveHovered === slice.category;

                return (
                  <circle
                    key={slice.category}
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={effectiveHovered === slice.category ? strokeWidth + 3 : strokeWidth}
                    strokeDasharray={`${Math.max(0, dashLength - 1.5)} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    opacity={isHighlighted ? 1 : 0.3}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredCat(slice.category)}
                    onMouseLeave={() => setHoveredCat(null)}
                    onClick={() => {
                      if (selectedCat === slice.category) {
                        onSelectCategory?.(slice.category);
                      } else {
                        setSelectedCat(slice.category);
                      }
                    }}
                  />
                );
              })}
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
              <span className="text-xs text-ink-muted break-words max-w-full leading-tight">
                {activeSlice ? activeSlice.category : 'Total'}
              </span>
              <span className="font-numbers text-xs sm:text-sm font-bold text-ink">
                {privacyHidden
                  ? '••••••'
                  : formatBRL(activeSlice ? activeSlice.amountCents : totalCents)}
              </span>
              {activeSlice && (
                <span className="font-numbers text-xs font-semibold text-ink-muted">
                  {Math.round(activeSlice.ratio * 100)}% do total
                </span>
              )}
            </div>
          </div>

          {selectedSlice && (
            <div
              role="status"
              className="flex w-full min-w-0 flex-wrap items-center gap-2.5 rounded-card border border-border bg-surface px-3.5 py-2.5 shadow-float"
            >
              <span
                className="h-3 w-3 shrink-0 rounded-full"
                style={{ backgroundColor: selectedSlice.color }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 break-words text-sm font-semibold text-ink">
                {selectedSlice.category}
              </span>
              <span className="font-numbers shrink-0 whitespace-nowrap text-sm font-bold text-ink">
                {privacyHidden ? '••••' : formatBRL(selectedSlice.amountCents)}
                <span className="ml-1.5 text-xs font-semibold text-ink-muted">
                  {Math.round(selectedSlice.ratio * 100)}%
                </span>
              </span>
              <Button variant="solid"
                type="button"
                onClick={() => onSelectCategory?.(selectedSlice.category)}
                className="shrink-0 basis-full sm:basis-auto md:basis-full"
              >
                Ver lançamentos
              </Button>
            </div>
          )}

          <div className="w-full min-w-0 flex-1 space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {slices.map((slice) => (
              <button
                key={slice.category}
                type="button"
                onMouseEnter={() => setHoveredCat(slice.category)}
                onMouseLeave={() => setHoveredCat(null)}
                onFocus={() => setHoveredCat(slice.category)}
                onBlur={() => setHoveredCat(null)}
                onClick={() => onSelectCategory?.(slice.category)}
                aria-label={`${slice.category}: ${privacyHidden ? 'valor oculto' : formatBRL(slice.amountCents)}, ${Math.round(slice.ratio * 100)}% do total. Ver lançamentos`}
                className="lumen-press w-full min-h-[44px] grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 text-xs py-1.5 px-2 rounded-chip hover:bg-surface-subtle-hover transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="min-w-0 text-ink-strong font-medium break-words">
                    {slice.category}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 whitespace-nowrap font-numbers">
                  <span className="text-ink-faint">
                    {Math.round(slice.ratio * 100)}%
                  </span>
                  <span className="font-semibold text-ink">
                    {privacyHidden ? '••••' : formatBRL(slice.amountCents)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
