import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  CreditCard as CardIcon,
  Landmark,
  ReceiptText,
  Scale,
  Plus,
  UserCircle,
  Wallet,
  X,
} from 'lucide-react';
import type {
  ParsedQuickEntry,
  SectionId,
} from '../../types/lumen';
import type { AuthUser } from '../../data/apiClient';
import {
  getBudgetSpentCents,
  getCardOpenInvoiceCents,
  type LumenState,
} from '../../data/lumenRepository';
import {
  cardLimitUsagePct,
  computeAccountBalancesCents,
  monthComparisonLabel,
  previousMonthKey,
} from '../../utils/dashboardInsights';
import { formatBRL, formatMonthLabel } from '../../utils/formatters';
import { QuickEntryBar } from '../QuickEntryBar';
import { RemindersCard } from '../RemindersCard';
import type { Reminder } from '../../utils/reminders';
import { CategoryDonutChart } from '../CategoryDonutChart';
import { MonthlyEvolutionChart } from '../MonthlyEvolutionChart';
import { ErrorBoundary } from '../ErrorBoundary';
import { useCountUp } from '../useCountUp';

interface OverviewViewProps {
  user: AuthUser;
  state: LumenState;
  selectedMonth: string;
  privacyHidden: boolean;
  onTogglePrivacy: () => void;
  onShiftMonth: (delta: number) => void;
  onQuickCommit: (entry: ParsedQuickEntry) => void;
  onNavigate: (section: SectionId) => void;
  reminders: Reminder[];
  onReminderAction: (reminder: Reminder) => void;
  onFilterByCategory: (category: string) => void;
  onViewTransactionsByType: (type: 'income' | 'expense') => void;
  onOpenNewTransaction: (mode?: 'expense' | 'income' | 'card' | 'transfer') => void;
  onOpenNewAccount: () => void;
  onOpenNewCard: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  user,
  state,
  selectedMonth,
  privacyHidden,
  onTogglePrivacy,
  onShiftMonth,
  onQuickCommit,
  onNavigate,
  reminders,
  onReminderAction,
  onFilterByCategory,
  onViewTransactionsByType,
  onOpenNewTransaction,
  onOpenNewAccount,
  onOpenNewCard,
}) => {
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Saldos de todas as contas numa passada só, memoizados: sem
  // recalcular por conta (nem duas vezes) a cada render.
  const accountBalances = useMemo(
    () => computeAccountBalancesCents(state.accounts, state.transactions),
    [state.accounts, state.transactions]
  );

  const totalBalanceCents = useMemo(
    () =>
      state.accounts.reduce(
        (sum, acc) => sum + (accountBalances.get(acc.id) ?? 0),
        0
      ),
    [state.accounts, accountBalances]
  );

  const monthTransactions = useMemo(
    () => state.transactions.filter((tx) => tx.date.startsWith(selectedMonth)),
    [state.transactions, selectedMonth]
  );

  const { monthIncomeCents, monthExpenseCents } = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of monthTransactions) {
      if (tx.type === 'income') income += tx.amountCents;
      else if (tx.type === 'expense') expense += tx.amountCents;
    }
    return { monthIncomeCents: income, monthExpenseCents: expense };
  }, [monthTransactions]);

  const monthNetCents = monthIncomeCents - monthExpenseCents;

  // Totais do mês anterior para a comparação do Balanço mensal.
  const prevMonthKey = previousMonthKey(selectedMonth);
  const { prevIncomeCents, prevExpenseCents } = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of state.transactions) {
      if (!tx.date.startsWith(prevMonthKey)) continue;
      if (tx.type === 'income') income += tx.amountCents;
      else if (tx.type === 'expense') expense += tx.amountCents;
    }
    return { prevIncomeCents: income, prevExpenseCents: expense };
  }, [state.transactions, prevMonthKey]);

  const cardInvoices = useMemo(
    () =>
      new Map(
        state.cards.map((card) => [
          card.id,
          getCardOpenInvoiceCents(card, state.transactions),
        ])
      ),
    [state.cards, state.transactions]
  );

  const budgetSpent = useMemo(
    () =>
      new Map(
        state.budgets.map((budget) => [
          budget.id,
          getBudgetSpentCents(budget.category, selectedMonth, state.transactions),
        ])
      ),
    [state.budgets, selectedMonth, state.transactions]
  );

  const hasAnyRecord =
    state.accounts.length > 0 ||
    state.cards.length > 0 ||
    state.transactions.length > 0 ||
    state.budgets.length > 0 ||
    state.goals.length > 0 ||
    state.subscriptions.length > 0;

  const showOnboarding = !hasAnyRecord && !bannerDismissed;
  const firstName = user.name.trim().split(' ')[0] || user.name;

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);

  const animatedBalanceCents = useCountUp(totalBalanceCents, {
    enabled: !privacyHidden,
    resetKey: selectedMonth,
  });

  return (
    // Mobile: coluna única na ordem de sempre (wrappers em
    // display:contents + order-* nos cards). A partir de lg: duas
    // colunas — principal larga e lateral — sem mudar cor/raio/fonte.
    <div className="flex flex-col gap-4 sm:gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] lg:items-start">
      <div className="contents lg:flex lg:flex-col lg:gap-6 lg:min-w-0 lumen-stagger">
        {/* Balance hero, Mobills-inspired: month, big balance, income/expense */}
        <section className="order-1 lumen-card rounded-panel bg-card px-5 py-6 sm:px-8 sm:py-8 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="h-10 w-10 rounded-full flex items-center justify-center text-on-solid text-xs font-display font-bold shrink-0"
                style={{ backgroundColor: user.avatarColor || '#0F172A' }}
                aria-hidden="true"
              >
                {firstName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink break-words">
                  Olá, {firstName}
                </p>
                <p className="text-xs text-ink-muted break-words">
                  Suas finanças em um só lugar
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              aria-label="Meu perfil"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-accent-text hover:bg-accent-tint-hover cursor-pointer shrink-0"
            >
              <UserCircle className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 flex items-center justify-center gap-1">
            <button
              type="button"
              onClick={() => onShiftMonth(-1)}
              aria-label="Mês anterior"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted-hover cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[150px] text-center text-sm font-bold text-ink capitalize">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => onShiftMonth(1)}
              aria-label="Próximo mês"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted-hover cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 text-center">
            <p className="text-sm text-ink-muted">Saldo atual em contas</p>
            <p className="mt-1 font-numbers text-[clamp(1.75rem,9vw,2.25rem)] sm:text-5xl font-bold tracking-tight text-ink whitespace-nowrap">
              <span className="sr-only">{mask(formatBRL(totalBalanceCents))}</span>
              <span aria-hidden="true">
                {mask(formatBRL(animatedBalanceCents))}
              </span>
            </p>
            <button
              type="button"
              onClick={onTogglePrivacy}
              aria-label={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
              className="mt-1 inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-ink-secondary hover:bg-surface-muted-hover cursor-pointer"
            >
              {privacyHidden ? (
                <EyeOff className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Eye className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 max-w-md lg:max-w-xl mx-auto">
            <button
              type="button"
              onClick={() => onViewTransactionsByType('income')}
              aria-label="Ver receitas do mês em Transações"
              className="lumen-press flex min-w-0 flex-col items-start gap-1.5 rounded-card px-3 py-2.5 text-left hover:bg-income-tint-hover transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2"><span className="h-8 w-8 rounded-full bg-income-bright text-on-solid flex items-center justify-center shrink-0">
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-xs text-ink-muted">Receitas</span>
              </span>
              <span className="block max-w-full font-numbers text-sm sm:text-lg font-bold text-income-text whitespace-nowrap">
                {mask(formatBRL(monthIncomeCents, true))}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onViewTransactionsByType('expense')}
              aria-label="Ver despesas do mês em Transações"
              className="lumen-press flex min-w-0 flex-col items-start gap-1.5 rounded-card px-3 py-2.5 text-left hover:bg-expense-tint-hover transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2"><span className="h-8 w-8 rounded-full bg-expense-bright text-on-solid flex items-center justify-center shrink-0">
                <ArrowDown className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-xs text-ink-muted">Despesas</span>
              </span>
              <span className="block max-w-full font-numbers text-sm sm:text-lg font-bold text-expense-text whitespace-nowrap">
                {mask(formatBRL(-monthExpenseCents))}
              </span>
            </button>
          </div>

          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => onOpenNewTransaction('expense')}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-accent hover:bg-accent-hover px-5 py-2.5 text-xs font-bold text-on-accent transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Novo lançamento
            </button>
            <button
              type="button"
              onClick={() => onOpenNewTransaction('transfer')}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full border border-border hover:bg-surface-subtle-hover px-5 py-2.5 text-xs font-semibold text-ink-secondary transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="h-4 w-4 text-accent-text" aria-hidden="true" />
              Transferir
            </button>
          </div>
        </section>
        {/* Onboarding Banner: automatically disappears when any account, card, or record is added */}
        {showOnboarding && (
          <section className="order-2 lumen-card relative rounded-control border-2 border-border-ink-soft bg-card p-card sm:p-card-md shadow-xs">
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dispensar aviso"
              className="absolute top-2 right-2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4 pr-7">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-ink">
                  Comece cadastrando sua primeira conta ou cartão
                </h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Assim que você adicionar sua primeira conta bancária ou cartão de crédito, este aviso desaparece automaticamente.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenNewAccount}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-chip bg-primary hover:bg-primary-hover px-4 py-2 text-xs font-semibold text-on-solid transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Criar primeira conta</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenNewCard}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-chip border border-border hover:bg-surface-subtle-hover px-4 py-2 text-xs font-semibold text-ink transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CardIcon className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
                  <span>Adicionar cartão</span>
                </button>
              </div>
            </div>
          </section>
        )}
        {/* Natural Language Quick Entry */}
        <QuickEntryBar
          accounts={state.accounts}
          cards={state.cards}
          onCommit={onQuickCommit}
          onRequireAccount={onOpenNewAccount}
          className="order-4"
        />
        {/* Planejamento mensal */}
        <section className="order-5">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">
              Planejamento mensal
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('budgets')}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text hover:underline cursor-pointer"
            >
              Ver planejamento
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md sm:p-card-lg shadow-card">
            {state.budgets.length === 0 ? (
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
                <button
                  type="button"
                  onClick={() => onNavigate('budgets')}
                  className="mt-5 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-accent hover:bg-accent-hover px-6 py-3 text-sm font-bold text-on-accent transition-colors cursor-pointer"
                >
                  Definir novo planejamento
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {state.budgets.slice(0, 4).map((budget) => {
                  const spent = budgetSpent.get(budget.id) ?? 0;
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
                      onClick={() => onNavigate('budgets')}
                      aria-label={
                        privacyHidden
                          ? `${budget.category}: valores ocultos. Ver planejamento`
                          : `${budget.category}: ${formatBRL(spent)} de ${formatBRL(budget.limitCents)}, ${pct}% do orçamento usado. Ver planejamento`
                      }
                      className="lumen-press w-full text-left cursor-pointer"
                    >
                      <span className="block text-sm">
                        <span className="block font-semibold text-ink break-words">
                          {budget.category}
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
                <button
                  type="button"
                  onClick={() => onNavigate('budgets')}
                  className="w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full border border-border hover:bg-surface-subtle-hover px-6 py-2.5 text-sm font-semibold text-ink-secondary transition-colors cursor-pointer"
                >
                  Definir novo planejamento
                </button>
              </div>
            )}
          </div>
        </section>
        {/* Accounts list */}
        <section className="order-9">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">Contas</h2>
            <button
              type="button"
              onClick={() => onNavigate('accounts')}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text hover:underline cursor-pointer"
            >
              Ver todas
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md shadow-card">
            {state.accounts.length === 0 ? (
              <p className="text-sm text-ink-muted text-center py-2">
                Nenhuma conta cadastrada ainda.
              </p>
            ) : (
              <div className="divide-y divide-border-subtle">
                {state.accounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => onNavigate('accounts')}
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
            <button
              type="button"
              onClick={onOpenNewAccount}
              className={state.accounts.length > 0 ? 'mt-4 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full border border-border hover:bg-surface-subtle-hover px-6 py-2.5 text-sm font-semibold text-ink-secondary transition-colors cursor-pointer' : 'mt-4 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-accent hover:bg-accent-hover px-6 py-3 text-sm font-bold text-on-accent transition-colors cursor-pointer'}
            >
              Adicionar conta
            </button>
            <div className="mt-4 pt-4 border-t border-border-subtle flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Total</span>
              <span className="font-numbers text-sm font-bold text-ink">
                {mask(formatBRL(totalBalanceCents))}
              </span>
            </div>
          </div>
        </section>
      </div>
      <div className="contents lg:flex lg:flex-col lg:gap-6 lg:min-w-0 lumen-stagger">
        {/* Central de avisos (lembretes); some quando não há avisos */}
        <RemindersCard
          reminders={reminders}
          privacyHidden={privacyHidden}
          onAction={onReminderAction}
          className="order-3"
        />
        {/* Despesas por categoria */}
        <section className="order-6 lumen-card rounded-panel bg-card p-card-md sm:p-card-lg shadow-card">
          {/* Gráfico com boundary próprio: se ele falhar, o resto do
              dashboard continua; trocar de mês tenta de novo sozinho. */}
          <ErrorBoundary
            variant="compact"
            label="gráfico de categorias"
            resetKeys={[selectedMonth]}
          >
            <CategoryDonutChart
              transactions={monthTransactions}
              onAddExpense={() => onOpenNewTransaction('expense')}
              onSelectCategory={onFilterByCategory}
              privacyHidden={privacyHidden}
            />
          </ErrorBoundary>
        </section>
        {/* Balanço mensal */}
        <section className="order-7">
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
                <button
                  type="button"
                  onClick={() => onOpenNewTransaction('expense')}
                  className="mt-5 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-accent hover:bg-accent-hover px-6 py-3 text-sm font-bold text-on-accent transition-colors cursor-pointer"
                >
                  Novo lançamento
                </button>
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
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-semibold text-ink">
                          {row.label}
                        </span>
                        <span
                          className={`font-numbers font-bold ${row.text}`}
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
                <div className="pt-4 border-t border-border-subtle flex items-center justify-between">
                  <span className="text-sm font-semibold text-ink">
                    Resultado do mês
                  </span>
                  <span
                    className={`font-numbers text-xl font-bold ${
                      monthNetCents >= 0 ? 'text-income-text' : 'text-expense-text'
                    }`}
                  >
                    {mask(formatBRL(monthNetCents, true))}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
        {/* Evolução histórica de 6 meses (realizado, sem projeção) */}
        <section className="order-8 lumen-card rounded-panel bg-card p-card-md sm:p-card-lg shadow-card">
          <ErrorBoundary
            variant="compact"
            label="gráfico de evolução mensal"
            resetKeys={[selectedMonth]}
          >
            <MonthlyEvolutionChart
              transactions={state.transactions}
              endMonthKey={selectedMonth}
              onAddExpense={() => onOpenNewTransaction('expense')}
              privacyHidden={privacyHidden}
            />
          </ErrorBoundary>
        </section>
        {/* Credit cards list */}
        <section className="order-10">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <h2 className="text-[15px] font-bold text-ink-secondary">
              Cartões de crédito
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('accounts')}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-text hover:underline cursor-pointer"
            >
              Ver todos
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="lumen-card rounded-panel bg-card p-card-md shadow-card">
            {state.cards.length === 0 ? (
              <div className="text-center py-3">
                <CardIcon className="h-8 w-8 text-ink-faint mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-ink-muted">
                  Você ainda não tem cartões de crédito cadastrados.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border-subtle">
                {state.cards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onNavigate('accounts')}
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
                          {mask(formatBRL(-(cardInvoices.get(card.id) ?? 0)))}
                        </span>
                      </span>
                      <span className="block text-xs text-ink-muted">
                        vence dia {card.dueDay}
                        {!privacyHidden &&
                          ` · ${cardLimitUsagePct(cardInvoices.get(card.id) ?? 0, card.limitCents)}% do limite`}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-ink-faint shrink-0" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onOpenNewCard}
              className={state.cards.length > 0 ? 'mt-4 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full border border-border hover:bg-surface-subtle-hover px-6 py-2.5 text-sm font-semibold text-ink-secondary transition-colors cursor-pointer' : 'mt-4 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-accent hover:bg-accent-hover px-6 py-3 text-sm font-bold text-on-accent transition-colors cursor-pointer'}
            >
              Adicionar cartão
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
