import { Button } from './ui/Button';
import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3 } from 'lucide-react';
import type { Transaction } from '../types/lumen';
import { buildMonthlyEvolution } from '../utils/dashboardInsights';
import {
  formatBRL,
  formatCompactBRL,
  formatMonthLabel,
} from '../utils/formatters';

interface MonthlyEvolutionChartProps {
  transactions: Transaction[];
  /** Mês selecionado no dashboard: é o último mês da janela. */
  endMonthKey: string;
  onAddExpense: () => void;
  privacyHidden?: boolean;
}

const MONTH_ABBR_PT = [
  'jan', 'fev', 'mar', 'abr', 'mai', 'jun',
  'jul', 'ago', 'set', 'out', 'nov', 'dez',
];

/** "2026-12" -> "dez" (o ano vai no tooltip/tabela). */
function monthAbbrLabel(monthKey: string): string {
  const month = Number(monthKey.slice(5, 7));
  return MONTH_ABBR_PT[month - 1] ?? monthKey;
}

// Geometria do SVG (viewBox fixo, escala com a largura do card).
const VIEW_W = 360;
const VIEW_H = 184;
const PLOT_LEFT = 56;
const PLOT_RIGHT = VIEW_W - 8;
const PLOT_TOP = 14;
const PLOT_BOTTOM = 152;
const BAR_W = 16;
const BAR_GAP = 4;

/**
 * Evolução histórica de receitas × despesas dos últimos 6 meses
 * (janela terminando no mês selecionado), em barras agrupadas SVG
 * com os tokens income/expense. Não é projeção: só o que já foi
 * lançado, na mesma regra do Balanço mensal (pendentes entram,
 * transferências fora). Toque/foco num mês mostra os valores com
 * sinal; a tabela sr-only entrega os mesmos dados ao leitor de tela.
 */
export const MonthlyEvolutionChart: React.FC<MonthlyEvolutionChartProps> = ({
  transactions,
  endMonthKey,
  onAddExpense,
  privacyHidden = false,
}) => {
  const points = useMemo(
    () => buildMonthlyEvolution(transactions, endMonthKey, 6),
    [transactions, endMonthKey]
  );
  // Mês em destaque no tooltip; null = o mês selecionado (último).
  const [activeMonth, setActiveMonth] = useState<string | null>(null);

  const hasData = points.some(
    (point) => point.incomeCents > 0 || point.expenseCents > 0
  );
  const maxCents = Math.max(
    1,
    ...points.flatMap((point) => [point.incomeCents, point.expenseCents])
  );
  const activePoint =
    points.find((point) => point.monthKey === activeMonth) ??
    points[points.length - 1];

  const groupW = (PLOT_RIGHT - PLOT_LEFT) / points.length;
  const barHeight = (cents: number) =>
    cents <= 0
      ? 0
      : Math.max(3, (cents / maxCents) * (PLOT_BOTTOM - PLOT_TOP));

  const mask = (formatted: string) =>
    privacyHidden ? 'R$ ••••••' : formatted;

  // Sinal explícito mesmo no zero, para não depender só da cor.
  const signedIncome = (cents: number) =>
    cents > 0 ? formatBRL(cents, true) : `+${formatBRL(0)}`;
  const signedExpense = (cents: number) =>
    cents > 0 ? formatBRL(-cents) : `-${formatBRL(0)}`;

  const chartSummary = activePoint
    ? privacyHidden
      ? `Gráfico de barras de receitas e despesas dos últimos 6 meses, até ${formatMonthLabel(endMonthKey)}. Valores ocultos.`
      : `Gráfico de barras de receitas e despesas dos últimos 6 meses, até ${formatMonthLabel(endMonthKey)}. Em ${formatMonthLabel(activePoint.monthKey)}: receitas de ${formatBRL(activePoint.incomeCents)}, despesas de ${formatBRL(activePoint.expenseCents)}, resultado de ${formatBRL(activePoint.netCents, true)}.`
    : 'Gráfico de barras de receitas e despesas dos últimos 6 meses.';

  return (
    <div className="flex flex-col h-full">
      <div className="mb-4">
        <h2 className="font-display text-base font-semibold text-ink">
          Evolução mensal
        </h2>
        <p className="text-xs text-ink-muted">
          Receitas e despesas dos últimos 6 meses. Toque em um mês para
          ver os valores
        </p>
      </div>

      {!hasData || !activePoint ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
          <div className="h-12 w-12 rounded-full bg-surface-subtle flex items-center justify-center text-ink-faint mb-3">
            <BarChart3 className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-ink-strong">
            Sem movimentação nos últimos 6 meses
          </p>
          <p className="mt-1 text-xs text-ink-muted max-w-xs">
            Lance receitas e despesas para acompanhar se você está melhor
            ou pior que no mês passado.
          </p>
          <Button variant="solid"
            type="button"
            onClick={onAddExpense}
            className="mt-4"
          >
            Novo lançamento
          </Button>
        </div>
      ) : (
        <>
          {/* Legenda com sinal além da cor */}
          <div
            className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold"
            aria-hidden="true"
          >
            <span className="inline-flex items-center gap-1.5 text-income-text">
              <span className="h-2.5 w-2.5 rounded-sm bg-income" />
              <ArrowUp className="h-3.5 w-3.5" />
              Receitas (+)
            </span>
            <span className="inline-flex items-center gap-1.5 text-expense-text">
              <span className="h-2.5 w-2.5 rounded-sm bg-expense" />
              <ArrowDown className="h-3.5 w-3.5" />
              Despesas (−)
            </span>
          </div>

          {/* Dados do gráfico para leitor de tela */}
          <table className="sr-only">
            <caption>
              Receitas e despesas dos últimos 6 meses, até{' '}
              {formatMonthLabel(endMonthKey)}
              {privacyHidden ? ' (valores ocultos)' : ''}
            </caption>
            <thead>
              <tr>
                <th scope="col">Mês</th>
                <th scope="col">Receitas</th>
                <th scope="col">Despesas</th>
                <th scope="col">Resultado</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.monthKey}>
                  <th scope="row">{formatMonthLabel(point.monthKey)}</th>
                  <td>
                    {privacyHidden
                      ? 'Valor oculto'
                      : signedIncome(point.incomeCents)}
                  </td>
                  <td>
                    {privacyHidden
                      ? 'Valor oculto'
                      : signedExpense(point.expenseCents)}
                  </td>
                  <td>
                    {privacyHidden
                      ? 'Valor oculto'
                      : formatBRL(point.netCents, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* No lg o card vive na coluna principal larga: teto de
              560px (centrado) para o gráfico não esticar nem alongar
              a coluna em monitor largo; abaixo disso, largura cheia. */}
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label={chartSummary}
            className="block w-full h-auto lg:max-w-[560px] lg:mx-auto"
          >
            {/* Grade horizontal: topo, meio e base */}
            {[maxCents, maxCents / 2, 0].map((value) => {
              const y =
                PLOT_BOTTOM -
                (value / maxCents) * (PLOT_BOTTOM - PLOT_TOP);
              return (
                <g key={value}>
                  <line
                    x1={PLOT_LEFT}
                    x2={PLOT_RIGHT}
                    y1={y}
                    y2={y}
                    className="stroke-border"
                    strokeWidth={1}
                  />
                  {!privacyHidden && (
                    <text
                      x={PLOT_LEFT - 6}
                      y={y + 4}
                      textAnchor="end"
                      fontSize={12}
                      className="fill-ink-muted font-numbers"
                    >
                      {formatCompactBRL(Math.round(value)).replace(/^R\$\s?/, '')}
                    </text>
                  )}
                </g>
              );
            })}

            {points.map((point, index) => {
              const groupX = PLOT_LEFT + index * groupW;
              const barsX = groupX + (groupW - (BAR_W * 2 + BAR_GAP)) / 2;
              const isActive = point.monthKey === activePoint.monthKey;
              const isSelectedMonth = point.monthKey === endMonthKey;
              const incomeH = barHeight(point.incomeCents);
              const expenseH = barHeight(point.expenseCents);
              return (
                <g key={point.monthKey}>
                  {isActive && (
                    <rect
                      x={groupX + 2}
                      y={4}
                      width={groupW - 4}
                      height={VIEW_H - 8}
                      rx={12}
                      className="fill-surface-muted"
                    />
                  )}
                  <rect
                    x={barsX}
                    y={PLOT_BOTTOM - incomeH}
                    width={BAR_W}
                    height={incomeH}
                    rx={4}
                    className="fill-income"
                  />
                  <rect
                    x={barsX + BAR_W + BAR_GAP}
                    y={PLOT_BOTTOM - expenseH}
                    width={BAR_W}
                    height={expenseH}
                    rx={4}
                    className="fill-expense"
                  />
                  <text
                    x={groupX + groupW / 2}
                    y={PLOT_BOTTOM + 20}
                    textAnchor="middle"
                    fontSize={13}
                    fontWeight={isSelectedMonth ? 700 : 500}
                    className={isActive ? 'fill-ink' : 'fill-ink-muted'}
                  >
                    {monthAbbrLabel(point.monthKey)}
                  </text>
                  {/* Alvo de toque/foco do mês inteiro */}
                  <rect
                    x={groupX}
                    y={0}
                    width={groupW}
                    height={VIEW_H}
                    fill="transparent"
                    tabIndex={0}
                    role="button"
                    aria-pressed={isActive}
                    aria-label={
                      privacyHidden
                        ? `${formatMonthLabel(point.monthKey)}: valores ocultos`
                        : `${formatMonthLabel(point.monthKey)}: receitas ${signedIncome(point.incomeCents)}, despesas ${signedExpense(point.expenseCents)}, resultado ${formatBRL(point.netCents, true)}`
                    }
                    className="cursor-pointer focus:outline-none"
                    onClick={() => setActiveMonth(point.monthKey)}
                    onFocus={() => setActiveMonth(point.monthKey)}
                    onMouseEnter={() => setActiveMonth(point.monthKey)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setActiveMonth(point.monthKey);
                      }
                    }}
                  />
                </g>
              );
            })}
          </svg>

          {/* Tooltip do mês ativo, com sinal além da cor */}
          <div
            role="status"
            className="mt-2 rounded-card border border-border bg-surface px-3.5 py-2.5 shadow-float"
          >
            <p className="text-sm font-semibold text-ink capitalize">
              {formatMonthLabel(activePoint.monthKey)}
              {activePoint.monthKey === endMonthKey && (
                <span className="ml-2 text-xs font-semibold text-accent-text">
                  mês selecionado
                </span>
              )}
            </p>
            <dl className="mt-1.5 space-y-1 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="inline-flex items-center gap-1.5 text-ink-muted">
                  <ArrowUp
                    className="h-3.5 w-3.5 text-income-text"
                    aria-hidden="true"
                  />
                  Receitas
                </dt>
                <dd className="font-numbers font-bold text-income-text whitespace-nowrap shrink-0">
                  {mask(signedIncome(activePoint.incomeCents))}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="inline-flex items-center gap-1.5 text-ink-muted">
                  <ArrowDown
                    className="h-3.5 w-3.5 text-expense-text"
                    aria-hidden="true"
                  />
                  Despesas
                </dt>
                <dd className="font-numbers font-bold text-expense-text whitespace-nowrap shrink-0">
                  {mask(signedExpense(activePoint.expenseCents))}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-1.5">
                <dt className="font-semibold text-ink">Resultado</dt>
                <dd
                  className={`font-numbers font-bold whitespace-nowrap shrink-0 ${
                    activePoint.netCents >= 0
                      ? 'text-income-text'
                      : 'text-expense-text'
                  }`}
                >
                  {mask(formatBRL(activePoint.netCents, true))}
                </dd>
              </div>
            </dl>
          </div>
        </>
      )}
    </div>
  );
};
