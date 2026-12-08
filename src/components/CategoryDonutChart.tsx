import React, { useMemo, useState } from 'react';
import { PieChart } from 'lucide-react';
import type { Transaction } from '../types/lumen';
import { formatBRL, getCategoryColor } from '../utils/formatters';

interface CategoryDonutChartProps {
  transactions: Transaction[];
  onAddExpense: () => void;
}

export const CategoryDonutChart: React.FC<CategoryDonutChartProps> = ({
  transactions,
  onAddExpense,
}) => {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);

  const { slices, totalCents } = useMemo(() => {
    const map = new Map<string, number>();
    let total = 0;

    for (const tx of transactions) {
      if (tx.type !== 'expense') continue;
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

  const activeSlice = hoveredCat
    ? slices.find((s) => s.category === hoveredCat)
    : undefined;

  let cumulativeOffset = 0;

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Despesas por Categoria
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Distribuição do período selecionado
          </p>
        </div>
      </div>

      {slices.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
          <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-400 mb-3">
            <PieChart className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Sem despesas neste mês
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
            Registre uma despesa para visualizar a divisão por categorias.
          </p>
          <button
            type="button"
            onClick={onAddExpense}
            className="mt-4 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white transition-colors cursor-pointer"
          >
            Lançar despesa
          </button>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-6 my-auto">
          <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 180 180" className="w-44 h-44 -rotate-90">
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                className="stroke-slate-100 dark:stroke-slate-800/70"
                strokeWidth={strokeWidth}
              />
              {slices.map((slice) => {
                const dashLength = slice.ratio * circumference;
                const dashOffset = -cumulativeOffset;
                cumulativeOffset += dashLength;
                const isHighlighted =
                  hoveredCat === null || hoveredCat === slice.category;

                return (
                  <circle
                    key={slice.category}
                    cx="90"
                    cy="90"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={hoveredCat === slice.category ? strokeWidth + 3 : strokeWidth}
                    strokeDasharray={`${Math.max(0, dashLength - 1.5)} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    opacity={isHighlighted ? 1 : 0.3}
                    className="transition-all duration-200 cursor-pointer"
                    onMouseEnter={() => setHoveredCat(slice.category)}
                    onMouseLeave={() => setHoveredCat(null)}
                  />
                );
              })}
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
                {activeSlice ? activeSlice.category : 'Total'}
              </span>
              <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
                {formatBRL(activeSlice ? activeSlice.amountCents : totalCents)}
              </span>
            </div>
          </div>

          <div className="w-full flex-1 space-y-2.5 max-h-52 overflow-y-auto pr-1">
            {slices.map((slice) => (
              <div
                key={slice.category}
                onMouseEnter={() => setHoveredCat(slice.category)}
                onMouseLeave={() => setHoveredCat(null)}
                className="flex items-center justify-between gap-3 text-xs py-1 cursor-default"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="text-slate-700 dark:text-slate-300 truncate">
                    {slice.category}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                  <span className="text-slate-400 dark:text-slate-500">
                    {Math.round(slice.ratio * 100)}%
                  </span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {formatBRL(slice.amountCents)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
