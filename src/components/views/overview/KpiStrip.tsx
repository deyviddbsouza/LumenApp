// Faixa de indicadores no topo da Principal, antes das duas
// colunas e sem classe de ordem (aparece primeiro em qualquer
// breakpoint). Quatro tiles:
// orçamento do mês, fatura em aberto, metas e saldo projetado.
// Nenhum número é recalculado aqui além de somas sobre fontes que a
// tela já computou (budgetsForMonth, cardInvoices, reminders).
import React from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CreditCard as CardIcon,
  PieChart,
  Target,
} from 'lucide-react';
import type { Goal, GoalContributionRecord, SectionId } from '../../../types/lumen';
import type { CardInvoiceSummary } from '../../../utils/cardInvoiceCycle';
import {
  goalEffectiveCurrentCents,
  goalProjection,
  type EffectiveBudget,
} from '../../../utils/planningInsights';
import type { Reminder } from '../../../utils/reminders';
import { formatBRL, formatDateBR } from '../../../utils/formatters';

type Mask = (formatted: string) => string;

export interface BudgetKpi {
  hasBudget: boolean;
  /** true quando o % veio só do teto geral (kind 'total'). */
  fromTotal: boolean;
  spentCents: number;
  limitCents: number;
  pct: number;
  isOver: boolean;
}

/**
 * % do orçamento vigente. Com teto geral, usa só ele: somar teto +
 * categorias contaria o mesmo gasto duas vezes (o teto já é todas
 * as despesas do mês). Sem teto, soma as categorias.
 */
export function budgetKpi(effectiveBudgets: EffectiveBudget[]): BudgetKpi {
  const total = effectiveBudgets.find((e) => e.budget.kind === 'total');
  const source = total ? [total] : effectiveBudgets;
  const spentCents = source.reduce((sum, e) => sum + e.spentCents, 0);
  const limitCents = source.reduce(
    (sum, e) => sum + e.effectiveLimitCents,
    0
  );
  return {
    hasBudget: source.length > 0 && limitCents > 0,
    fromTotal: Boolean(total),
    spentCents,
    limitCents,
    pct: limitCents > 0 ? Math.round((spentCents / limitCents) * 100) : 0,
    isOver: limitCents > 0 && spentCents > limitCents,
  };
}

/** Soma das faturas atuais já calculadas (openCents por cartão). */
export function openInvoicesKpi(
  cardInvoices: Map<string, CardInvoiceSummary>
): { cardsCount: number; openCents: number } {
  let openCents = 0;
  for (const summary of cardInvoices.values()) openCents += summary.openCents;
  return { cardsCount: cardInvoices.size, openCents };
}

export interface GoalsKpi {
  goalsCount: number;
  /** % agregado; cada meta entra no máximo com 100% do alvo. */
  pct: number;
  currentCents: number;
  targetCents: number;
  /** Metas vencidas ou atrasadas no ritmo atual. */
  lateCount: number;
}

/**
 * % agregado das metas pelo progresso efetivo (aportes + variação
 * da conta vinculada). A contagem de atrasadas usa o status da
 * projeção (overdue = data-alvo passada; late = atinge depois do
 * alvo no ritmo atual) — a mesma fonte da tela de Planejamento.
 */
export function goalsKpi(
  goals: Goal[],
  goalContributions: GoalContributionRecord[],
  accountBalances: Map<string, number>,
  todayISO: string
): GoalsKpi {
  let currentCents = 0;
  let targetCents = 0;
  let lateCount = 0;
  for (const goal of goals) {
    const effective = goalEffectiveCurrentCents(
      goal,
      goal.linkedAccountId
        ? (accountBalances.get(goal.linkedAccountId) ?? null)
        : null
    );
    currentCents += Math.min(Math.max(0, effective), Math.max(0, goal.targetCents));
    targetCents += Math.max(0, goal.targetCents);
    const status = goalProjection(goal, todayISO, {
      contributions: goalContributions.filter((c) => c.goalId === goal.id),
      effectiveCurrentCents: effective,
    }).status;
    if (status === 'overdue' || status === 'late') lateCount += 1;
  }
  return {
    goalsCount: goals.length,
    pct:
      targetCents > 0 ? Math.round((currentCents / targetCents) * 100) : 0,
    currentCents,
    targetCents,
    lateCount,
  };
}

/** Aviso de saldo projetado negativo já calculado, se existir. */
export function projectedBalanceKpi(
  reminders: Reminder[]
): Reminder | undefined {
  return reminders.find((r) => r.kind === 'negative-projected-balance');
}

export interface KpiStripProps {
  effectiveBudgets: EffectiveBudget[];
  cardInvoices: Map<string, CardInvoiceSummary>;
  goals: Goal[];
  goalContributions: GoalContributionRecord[];
  accountBalances: Map<string, number>;
  accountsCount: number;
  reminders: Reminder[];
  todayISO: string;
  privacyHidden: boolean;
  mask: Mask;
  onNavigate: (section: SectionId) => void;
}

const tileClass =
  'lumen-card flex h-full min-h-24 w-full flex-col items-start gap-1 rounded-card bg-card p-3.5 sm:p-4 text-left shadow-card';
const labelClass =
  'flex items-center gap-1.5 text-xs font-semibold text-ink-faint';
const valueClass =
  'font-numbers text-lg sm:text-xl font-bold leading-tight text-ink break-words';
const subClass = 'text-xs text-ink-faint break-words';

export const KpiStrip: React.FC<KpiStripProps> = ({
  effectiveBudgets,
  cardInvoices,
  goals,
  goalContributions,
  accountBalances,
  accountsCount,
  reminders,
  todayISO,
  privacyHidden,
  mask,
  onNavigate,
}) => {
  const budget = budgetKpi(effectiveBudgets);
  const invoices = openInvoicesKpi(cardInvoices);
  const goalsSummary = goalsKpi(
    goals,
    goalContributions,
    accountBalances,
    todayISO
  );
  const projected = projectedBalanceKpi(reminders);

  const budgetStatus = budget.isOver
    ? 'Estourou o limite'
    : budget.pct >= 85
      ? 'Perto do limite'
      : 'Dentro do limite';

  return (
    <div role="region" aria-label="Indicadores do mês" className="order-2 md:col-span-2">
      {/* 2x2 no celular; 4 em linha no tablet (largura cheia) e no
          desktop largo. No lg a coluna principal é estreita demais
          para 4 tiles sem apertar os valores, então volta a 2x2. */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('budgets')}
          aria-label={
            !budget.hasBudget
              ? 'Orçamento do mês: nenhum orçamento definido. Ver planejamento'
              : privacyHidden
                ? `Orçamento do mês: valores ocultos, ${budgetStatus.toLowerCase()}. Ver planejamento`
                : `Orçamento do mês: ${budget.pct}% usado, ${formatBRL(budget.spentCents)} de ${formatBRL(budget.limitCents)}. Ver planejamento`
          }
          className={`${tileClass} lumen-press cursor-pointer`}
        >
          <span className={labelClass}>
            <PieChart className="h-4 w-4 shrink-0" aria-hidden="true" />
            Orçamento do mês
          </span>
          {budget.hasBudget ? (
            <>
              <span
                className={`${valueClass} ${
                  budget.isOver
                    ? 'text-expense-text'
                    : budget.pct >= 85
                      ? 'text-attention-text'
                      : ''
                }`}
              >
                {privacyHidden ? '••%' : `${budget.pct}%`}
              </span>
              <span className={subClass}>
                {privacyHidden
                  ? budgetStatus
                  : `${mask(formatBRL(budget.spentCents))} de ${mask(formatBRL(budget.limitCents))}`}
              </span>
              {!privacyHidden && (budget.isOver || budget.pct >= 85) && (
                <span
                  className={`flex items-center gap-1 text-xs font-semibold ${
                    budget.isOver ? 'text-expense-text' : 'text-attention-text'
                  }`}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {budgetStatus}
                </span>
              )}
            </>
          ) : (
            <>
              <span className={valueClass}>Sem orçamento</span>
              <span className={subClass}>Toque para definir um limite</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          aria-label={
            invoices.cardsCount === 0
              ? 'Fatura em aberto: nenhum cartão cadastrado. Ver contas e cartões'
              : privacyHidden
                ? 'Fatura em aberto: valor oculto. Ver contas e cartões'
                : `Fatura em aberto: ${formatBRL(invoices.openCents)} em ${invoices.cardsCount} ${invoices.cardsCount === 1 ? 'cartão' : 'cartões'}. Ver contas e cartões`
          }
          className={`${tileClass} lumen-press cursor-pointer`}
        >
          <span className={labelClass}>
            <CardIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            Fatura em aberto
          </span>
          {invoices.cardsCount === 0 ? (
            <>
              <span className={valueClass}>Sem cartão</span>
              <span className={subClass}>Toque para adicionar um cartão</span>
            </>
          ) : (
            <>
              <span className={valueClass}>
                {mask(formatBRL(invoices.openCents))}
              </span>
              <span className={subClass}>
                {privacyHidden
                  ? '•• cartões'
                  : invoices.openCents === 0
                    ? 'Nada a pagar agora'
                    : `${invoices.cardsCount} ${invoices.cardsCount === 1 ? 'cartão' : 'cartões'}`}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigate('budgets')}
          aria-label={
            goalsSummary.goalsCount === 0
              ? 'Metas: nenhuma meta criada. Ver planejamento'
              : privacyHidden
                ? `Metas: valores ocultos${goalsSummary.lateCount > 0 ? ', com metas atrasadas' : ''}. Ver planejamento`
                : `Metas: ${goalsSummary.pct}% do total guardado${goalsSummary.lateCount > 0 ? `, ${goalsSummary.lateCount} ${goalsSummary.lateCount === 1 ? 'atrasada' : 'atrasadas'}` : ''}. Ver planejamento`
          }
          className={`${tileClass} lumen-press cursor-pointer`}
        >
          <span className={labelClass}>
            <Target className="h-4 w-4 shrink-0" aria-hidden="true" />
            Metas
          </span>
          {goalsSummary.goalsCount === 0 ? (
            <>
              <span className={valueClass}>Sem metas</span>
              <span className={subClass}>Toque para criar a primeira</span>
            </>
          ) : (
            <>
              <span className={valueClass}>
                {privacyHidden ? '••%' : `${goalsSummary.pct}%`}
              </span>
              <span className={subClass}>
                {privacyHidden
                  ? '•• metas'
                  : `${mask(formatBRL(goalsSummary.currentCents))} de ${mask(formatBRL(goalsSummary.targetCents))}`}
              </span>
              {goalsSummary.lateCount > 0 && (
                <span className="flex items-center gap-1 text-xs font-semibold text-attention-text">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {privacyHidden
                    ? '•• atrasadas'
                    : `${goalsSummary.lateCount} ${goalsSummary.lateCount === 1 ? 'atrasada' : 'atrasadas'}`}
                </span>
              )}
            </>
          )}
        </button>

        {/* Sem clique: o aviso completo vive no card de Avisos. */}
        <div className={tileClass}>
          <span className={labelClass}>
            <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
            Saldo projetado
          </span>
          {projected ? (
            <>
              <span className={`${valueClass} text-expense-text`}>
                {mask(formatBRL(projected.amountCents))}
              </span>
              <span className="flex items-center gap-1 text-xs font-semibold text-expense-text">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Fica negativo
                {!privacyHidden && projected.projectedDate
                  ? ` em ${formatDateBR(projected.projectedDate)}`
                  : ''}
              </span>
            </>
          ) : accountsCount === 0 ? (
            <>
              <span className={valueClass}>Sem contas</span>
              <span className={subClass}>
                Cadastre uma conta para projetar o saldo
              </span>
            </>
          ) : (
            <>
              <span className={`${valueClass} flex items-center gap-1.5 text-success-text`}>
                <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                Em dia
              </span>
              <span className={subClass}>
                {privacyHidden ? 'Nos próximos dias' : 'Próximos 30 dias'}
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
