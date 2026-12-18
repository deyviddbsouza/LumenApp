// Seções da Principal abaixo do hero: planejamento, balanço mensal,
// contas e cartões. Extraídas de OverviewView sem mudança visual.
import React from 'react';
import {
  ChevronRight,
  CreditCard as CardIcon,
  ReceiptText,
  Scale,
  Wallet,
} from 'lucide-react';
import { Button } from '../../ui/Button';
import type { LumenState, getCardInvoiceSummary } from '../../../data/lumenRepository';
import {
  cardLimitUsagePct,
  monthComparisonLabel,
} from '../../../utils/dashboardInsights';
import {
  budgetLabel,
  sortBudgetsByRisk,
  type budgetsForMonth,
} from '../../../utils/planningInsights';
import { formatBRL, formatDateBR, formatMonthLabel } from '../../../utils/formatters';

type Mask = (formatted: string) => string;

export interface PlanningSummaryProps {
  effectiveBudgets: ReturnType<typeof budgetsForMonth>;
  privacyHidden: boolean;
  mask: Mask;
  onNavigateBudgets: () => void;
}

export const PlanningSummary: React.FC<PlanningSummaryProps> = ({
  effectiveBudgets,
  privacyHidden,
  mask,
  onNavigateBudgets,
}) => {
  return (
        <section className="order-6">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">
              Planejamento mensal
            </h2>
            <button
              type="button"
              onClick={() => onNavigateBudgets()}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text hover:underline cursor-pointer"
            >
              Ver planejamento
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md sm:p-card-lg shadow-card">
            {effectiveBudgets.length === 0 ? (
              <div className="text-center py-3">
                <ReceiptText
                  className="h-10 w-10 text-ink mx-auto mb-3"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-ink max-w-sm mx-auto">
                  Você ainda não possui um planejamento definido para este mês.
                </p>
                <p className="mt-2 text-xs text-ink-muted">
                  Defina limites por categoria e acompanhe seus gastos de perto.
                </p>
                <Button size="md"
                  type="button"
                  onClick={() => onNavigateBudgets()}
                  className="mt-5 w-full sm:w-auto sm:min-w-72 mx-auto flex"
                >
                  Definir novo planejamento
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {sortBudgetsByRisk(
                  effectiveBudgets.map((effective) => ({
                    budget: {
                      ...effective.budget,
                      limitCents: effective.effectiveLimitCents,
                    },
                    spentCents: effective.spentCents,
                    pct:
                      effective.effectiveLimitCents > 0
                        ? Math.round(
                            (effective.spentCents /
                              effective.effectiveLimitCents) *
                              100
                          )
                        : 0,
                    isOver:
                      effective.spentCents > effective.effectiveLimitCents,
                  }))
                )
                  .slice(0, 4)
                  .map(({ budget, spentCents: spent }) => {
                  const ratio =
                    budget.limitCents > 0
                      ? Math.min(1, spent / budget.limitCents)
                      : 0;
                  const over = spent > budget.limitCents;
                  const pct =
                    budget.limitCents > 0
                      ? Math.round((spent / budget.limitCents) * 100)
                      : 0;
                  return (
                    <button
                      key={budget.id}
                      type="button"
                      onClick={() => onNavigateBudgets()}
                      aria-label={
                        privacyHidden
                          ? `${budgetLabel(budget)}: valores ocultos. Ver planejamento`
                          : `${budgetLabel(budget)}: ${formatBRL(spent)} de ${formatBRL(budget.limitCents)}, ${pct}% do orçamento usado. Ver planejamento`
                      }
                      className="lumen-press w-full text-left cursor-pointer"
                    >
                      <span className="block text-sm">
                        <span className="block font-semibold text-ink break-words">
                          {budgetLabel(budget)}
                        </span>
                        <span className="mt-0.5 block text-xs text-ink-muted whitespace-nowrap">
                          <span
                            className={`font-numbers ${
                              over
                                ? 'font-bold text-expense-text'
                                : 'font-bold text-ink'
                            }`}
                          >
                            {mask(formatBRL(spent))}
                          </span>{' '}
                          de{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(budget.limitCents))}
                          </span>
                        </span>
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-3 text-xs">
                        <span
                          className={
                            over
                              ? 'font-bold text-expense-text'
                              : 'font-semibold text-ink-muted'
                          }
                        >
                          {over
                            ? 'Estourou'
                            : privacyHidden
                              ? 'Dentro do limite'
                              : `${pct}% usado`}
                        </span>
                        {!privacyHidden && (
                          <span className="font-numbers text-ink-muted whitespace-nowrap shrink-0">
                            {over
                              ? `passou ${formatBRL(spent - budget.limitCents)}`
                              : `restam ${formatBRL(budget.limitCents - spent)}`}
                          </span>
                        )}
                      </span>
                      <span
                        className="mt-1.5 block h-2 rounded-full bg-surface-muted overflow-hidden"
                        aria-hidden="true"
                      >
                        <span
                          className={`lumen-progress-bar block h-full rounded-full ${
                            over ? 'bg-expense-bright' : 'bg-accent'
                          }`}
                          style={{ width: `${Math.round(ratio * 100)}%` }}
                        />
                      </span>
                    </button>
                  );
                })}
                <Button variant="secondary" size="md"
                  type="button"
                  onClick={() => onNavigateBudgets()}
                  className="w-full sm:w-auto sm:min-w-72 md:w-full md:min-w-0 mx-auto flex text-ink-secondary"
                >
                  Definir novo planejamento
                </Button>
              </div>
            )}
          </div>
        </section>
  );
};

export interface MonthlyBalanceProps {
  selectedMonth: string;
  monthIncomeCents: number;
  monthExpenseCents: number;
  prevIncomeCents: number;
  prevExpenseCents: number;
  prevMonthKey: string;
  privacyHidden: boolean;
  mask: Mask;
  onOpenNewTransaction: (mode?: 'expense' | 'income' | 'card' | 'transfer') => void;
}

export const MonthlyBalance: React.FC<MonthlyBalanceProps> = ({
  selectedMonth,
  monthIncomeCents,
  monthExpenseCents,
  prevIncomeCents,
  prevExpenseCents,
  prevMonthKey,
  privacyHidden,
  mask,
  onOpenNewTransaction,
}) => {
  return (
        <section className="order-9">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">
              Balanço mensal
            </h2>
            <span className="text-xs text-ink-muted">
              {formatMonthLabel(selectedMonth)}
            </span>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md sm:p-card-lg shadow-card">
            {monthIncomeCents === 0 && monthExpenseCents === 0 ? (
              <div className="text-center py-3">
                <Scale
                  className="h-10 w-10 text-ink mx-auto mb-3"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-ink max-w-sm mx-auto">
                  Nenhuma movimentação neste mês ainda.
                </p>
                <p className="mt-2 text-xs text-ink-muted">
                  Lance suas receitas e despesas para ver o balanço do mês.
                </p>
                <Button size="md"
                  type="button"
                  onClick={() => onOpenNewTransaction('expense')}
                  className="mt-5 w-full sm:w-auto sm:min-w-72 md:w-full md:min-w-0 mx-auto flex"
                >
                  Novo lançamento
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {[
                  {
                    label: 'Receitas',
                    cents: monthIncomeCents,
                    signedCents: monthIncomeCents,
                    bar: 'bg-income-bright',
                    text: 'text-income-text',
                    comparison: monthComparisonLabel(
                      'receitas',
                      monthIncomeCents,
                      prevIncomeCents,
                      prevMonthKey
                    ),
                  },
                  {
                    label: 'Despesas',
                    cents: monthExpenseCents,
                    signedCents: -monthExpenseCents,
                    bar: 'bg-expense-bright',
                    text: 'text-expense-text',
                    comparison: monthComparisonLabel(
                      'despesas',
                      monthExpenseCents,
                      prevExpenseCents,
                      prevMonthKey
                    ),
                  },
                ].map((row) => {
                  const max = Math.max(monthIncomeCents, monthExpenseCents, 1);
                  return (
                    <div key={row.label}>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm">
                        <span className="font-semibold text-ink">
                          {row.label}
                        </span>
                        <span
                          className={`font-numbers font-bold whitespace-nowrap shrink-0 ${row.text}`}
                        >
                          {mask(formatBRL(row.signedCents, true))}
                        </span>
                      </div>
                      <div
                        className="mt-1.5 h-2.5 rounded-full bg-surface-muted overflow-hidden"
                        aria-hidden="true"
                      >
                        <div
                          className={`lumen-progress-bar h-full rounded-full ${row.bar}`}
                          style={{
                            width: `${Math.round((row.cents / max) * 100)}%`,
                          }}
                        />
                      </div>
                      {!privacyHidden && row.comparison && (
                        <p className="mt-1 text-xs text-ink-muted">
                          {row.comparison.charAt(0).toUpperCase() +
                            row.comparison.slice(1)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
  );
};

export interface AccountsSummaryProps {
  accounts: LumenState['accounts'];
  accountBalances: Map<string, number>;
  totalBalanceCents: number;
  mask: Mask;
  onNavigateAccounts: () => void;
  onOpenNewAccount: () => void;
}

export const AccountsSummary: React.FC<AccountsSummaryProps> = ({
  accounts,
  accountBalances,
  totalBalanceCents,
  mask,
  onNavigateAccounts,
  onOpenNewAccount,
}) => {
  return (
        <section className="order-10">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">Contas</h2>
            <button
              type="button"
              onClick={() => onNavigateAccounts()}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text hover:underline cursor-pointer"
            >
              Ver todas
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md shadow-card">
            {accounts.length === 0 ? (
              <p className="text-sm text-ink-muted text-center py-2">
                Nenhuma conta cadastrada ainda.
              </p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {accounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => onNavigateAccounts()}
                    className="lumen-press w-full flex items-center gap-3 py-3 text-left cursor-pointer"
                  >
                    <span className="h-10 w-10 rounded-control border border-accent-border-soft text-accent-text flex items-center justify-center shrink-0">
                      <Wallet className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-ink break-words">
                        {acc.name}
                      </span>
                      <span
                        className={`block font-numbers text-sm font-semibold ${
                          (accountBalances.get(acc.id) ?? 0) < 0
                            ? 'text-expense-text'
                            : 'text-ink'
                        }`}
                      >
                        {mask(
                          formatBRL(accountBalances.get(acc.id) ?? 0)
                        )}
                      </span>
                    </span>
                    <ChevronRight className="h-5 w-5 text-accent-text shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <Button
              variant={accounts.length > 0 ? 'secondary' : 'primary'}
              size="md"
              type="button"
              onClick={onOpenNewAccount}
              className="mt-4 w-full sm:w-auto sm:min-w-72 md:w-full md:min-w-0 mx-auto flex"
            >
              Adicionar conta
            </Button>
            <div className="mt-4 pt-4 border-t border-border-subtle flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Total</span>
              <span className="font-numbers text-sm font-bold text-ink">
                {mask(formatBRL(totalBalanceCents))}
              </span>
            </div>
          </div>
        </section>
  );
};

export interface CardsSummaryProps {
  cards: LumenState['cards'];
  cardInvoices: Map<string, ReturnType<typeof getCardInvoiceSummary>>;
  privacyHidden: boolean;
  mask: Mask;
  onNavigateAccounts: () => void;
  onOpenNewCard: () => void;
}

export const CardsSummary: React.FC<CardsSummaryProps> = ({
  cards,
  cardInvoices,
  privacyHidden,
  mask,
  onNavigateAccounts,
  onOpenNewCard,
}) => {
  return (
        <section className="order-11">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">
              Cartões de crédito
            </h2>
            <button
              type="button"
              onClick={() => onNavigateAccounts()}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text hover:underline cursor-pointer"
            >
              Ver todos
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md shadow-card">
            {cards.length === 0 ? (
              <div className="text-center py-3">
                <CardIcon className="h-8 w-8 text-ink-faint mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-ink-muted">
                  Você ainda não tem cartões de crédito cadastrados.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border-subtle">
                {cards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onNavigateAccounts()}
                    className="lumen-press w-full flex items-center gap-3 py-3 text-left cursor-pointer"
                  >
                    <span className="h-10 w-10 rounded-control border border-accent-border-soft text-accent-text flex items-center justify-center shrink-0">
                      <CardIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-ink break-words">
                        {card.issuer} {card.name}
                      </span>
                      <span className="block text-xs text-ink-muted">
                        Fatura atual:{' '}
                        <span className="font-numbers font-semibold text-expense-text">
                          {mask(formatBRL(-(cardInvoices.get(card.id)?.openCents ?? 0)))}
                        </span>
                      </span>
                      <span className="block text-xs text-ink-muted">
                        {cardInvoices.get(card.id)?.cycle
                          ? `vence ${formatDateBR(cardInvoices.get(card.id)?.cycle?.dueDate ?? '')}`
                          : `vence dia ${card.dueDay}`}
                        {!privacyHidden &&
                          ` · ${cardLimitUsagePct(cardInvoices.get(card.id)?.committedCents ?? 0, card.limitCents)}% do limite`}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-ink-faint shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <Button
              variant={cards.length > 0 ? 'secondary' : 'primary'}
              size="md"
              type="button"
              onClick={onOpenNewCard}
              className="mt-4 w-full sm:w-auto sm:min-w-72 md:w-full md:min-w-0 mx-auto flex"
            >
              Adicionar cartão
            </Button>
          </div>
        </section>
  );
};
