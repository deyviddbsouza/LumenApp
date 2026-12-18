import { Button, IconButton } from '../ui/Button';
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
  Minus,
  ReceiptText,
  Scale,
  TrendingDown,
  TrendingUp,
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
  getCardInvoiceSummary,
  type LumenState,
} from '../../data/lumenRepository';
import {
  buildDashboardInsights,
  cardLimitUsagePct,
  computeAccountBalancesCents,
  monthComparisonLabel,
  monthNamePt,
  monthResultComposition,
  monthResultVariation,
  pendingAccountTotalsCents,
  previousMonthKey,
} from '../../utils/dashboardInsights';
import {
  budgetLabel,
  budgetsForMonth,
  sortBudgetsByRisk,
} from '../../utils/planningInsights';
import {
  formatBRL,
  formatDateBR,
  formatMonthLabel,
  getTodayISO,
} from '../../utils/formatters';
import { QuickEntryBar } from '../QuickEntryBar';
import { RemindersCard } from '../RemindersCard';
import type { Reminder } from '../../utils/reminders';
import { CategoryDonutChart } from '../CategoryDonutChart';
import { MonthlyEvolutionChart } from '../MonthlyEvolutionChart';
import { ErrorBoundary } from '../ErrorBoundary';
import { useCountUp } from '../useCountUp';
import { isBalanceAdjustmentTx } from '../../utils/balanceAdjustment';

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
  /** Atalho do aviso de fatura: abre o pagamento daquele cartão. */
  onPayCardInvoiceRequest?: (cardId: string) => void;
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
  onPayCardInvoiceRequest,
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
      if (isBalanceAdjustmentTx(tx)) continue;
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
      if (!tx.date.startsWith(prevMonthKey) || isBalanceAdjustmentTx(tx)) continue;
      if (tx.type === 'income') income += tx.amountCents;
      else if (tx.type === 'expense') expense += tx.amountCents;
    }
    return { prevIncomeCents: income, prevExpenseCents: expense };
  }, [state.transactions, prevMonthKey]);

  // Variação do resultado (fluxo) vs mês anterior; só com base real
  // (mês anterior com movimentação), nunca percentual inventado.
  const prevNetCents = prevIncomeCents - prevExpenseCents;
  const resultVariation = monthResultVariation(monthNetCents, prevNetCents);
  const hasVariationBase = prevIncomeCents > 0 || prevExpenseCents > 0;

  // Contexto do saldo (estoque): pendências em conta ainda não
  // entraram/saíram dele.
  const pendingTotals = useMemo(
    () => pendingAccountTotalsCents(state.transactions),
    [state.transactions]
  );

  // Composição do resultado (cartão/pendentes) para o rótulo sob o
  // número: competência não é dinheiro em conta.
  const resultComposition = useMemo(
    () => monthResultComposition(monthTransactions),
    [monthTransactions]
  );

  const insights = useMemo(
    () =>
      buildDashboardInsights({
        transactions: state.transactions,
        budgets: state.budgets,
        selectedMonth,
        today: getTodayISO(),
        totalBalanceCents,
      }),
    [state.transactions, state.budgets, selectedMonth, totalBalanceCents]
  );
  const hasMonthMovement = monthIncomeCents > 0 || monthExpenseCents > 0;

  const cardInvoices = useMemo(
    () =>
      new Map(
        state.cards.map((card) => [
          card.id,
          getCardInvoiceSummary(card, state.transactions),
        ])
      ),
    [state.cards, state.transactions]
  );

  // Orçamentos vigentes no mês exibido (limite efetivo com rollover).
  const effectiveBudgets = useMemo(
    () => budgetsForMonth(state.budgets, selectedMonth, state.transactions),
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
    // Ordem de leitura pedida: 1 saldo e resumo, 2 ações rápidas
    // (lançamento rápido; Novo lançamento/Transferir já estão no
    // hero), 3 alertas (avisos), 4 planejamento, 5 despesas por
    // categoria, 6 evolução (com o balanço como detalhe logo depois,
    // sem repetir o resultado que já está no hero), 7 contas e
    // cartões. O banner de primeiros passos (order-2, só sem nenhum
    // registro) fica entre o saldo e as ações: para quem já usa, a
    // sequência é exatamente 1→7.
    // Mobile: coluna única nessa ordem (wrappers em
    // display:contents + order-* nos cards). Tablet (md): grade de
    // 2 colunas lida por linha na mesma ordem (saldo, ações rápidas
    // e alertas em largura cheia; planejamento+categorias,
    // evolução+balanço e contas+cartões em pares).
    // A partir de lg: duas colunas rebalanceadas — principal com
    // saldo, ações rápidas, planejamento e evolução (gráfico largo);
    // lateral com alertas no topo (visíveis sem rolar), categorias,
    // balanço, contas e cartões. Sem mudar cor/raio/fonte.
    <div className="flex flex-col gap-4 sm:gap-6 md:grid md:grid-cols-2 md:items-start lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
      <div className="contents lg:flex lg:flex-col lg:gap-6 lg:min-w-0 lumen-stagger">
        {/* Balance hero, Mobills-inspired: month, big balance, income/expense */}
        <section className="order-1 md:col-span-2 lumen-card rounded-panel bg-card px-5 py-6 sm:px-8 sm:py-8 shadow-card">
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
            <IconButton
              type="button"
              onClick={() => onNavigate('profile')}
              aria-label="Meu perfil"
              className="text-accent-text hover:bg-accent-tint-hover"
            >
              <UserCircle className="h-6 w-6" aria-hidden="true" />
            </IconButton>
          </div>

          {/* Saldo = estoque de hoje (soma das contas). Fica separado
              da movimentação do mês (fluxo) pelo divisor abaixo: o
              seletor de mês pertence ao fluxo, não ao saldo. */}
          <div className="mt-6">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Saldo atual em contas
              </p>
              <IconButton
                type="button"
                onClick={onTogglePrivacy}
                aria-label={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
                className="-my-2 -mr-2 text-ink-secondary hover:bg-surface-muted-hover"
              >
                {privacyHidden ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </IconButton>
            </div>
            <p
              className={`mt-1 font-numbers text-[clamp(2rem,9.5vw,2.75rem)] sm:text-6xl lg:text-4xl xl:text-5xl font-bold tracking-tight whitespace-nowrap ${
                totalBalanceCents < 0 ? 'text-expense-text' : 'text-ink'
              }`}
            >
              <span className="sr-only">{mask(formatBRL(totalBalanceCents))}</span>
              <span aria-hidden="true">
                {mask(formatBRL(animatedBalanceCents))}
              </span>
            </p>
            <p className="mt-1.5 text-sm text-ink-muted">
              {state.accounts.length === 0
                ? 'Nenhuma conta cadastrada ainda'
                : `Soma de ${state.accounts.length} ${
                    state.accounts.length === 1 ? 'conta' : 'contas'
                  }`}
              {pendingTotals.expenseCents > 0 && (
                <>
                  {' · '}
                  <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                    {mask(formatBRL(pendingTotals.expenseCents))}
                  </span>{' '}
                  em despesas pendentes a pagar
                </>
              )}
              {pendingTotals.incomeCents > 0 && (
                <>
                  {' · '}
                  <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                    {mask(formatBRL(pendingTotals.incomeCents))}
                  </span>{' '}
                  a receber
                </>
              )}
            </p>
          </div>

          {/* Movimentação = fluxo do mês selecionado. */}
          <div className="mt-6 border-t border-border-subtle pt-5">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Movimentação do mês
              </p>
              <div className="-ml-2 flex items-center gap-1 sm:ml-0 sm:-mr-2">
                <IconButton
                  type="button"
                  onClick={() => onShiftMonth(-1)}
                  aria-label="Mês anterior"
                  className="text-ink-secondary hover:bg-surface-muted-hover"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </IconButton>
                <span className="min-w-[132px] text-center text-sm font-bold text-ink capitalize">
                  {formatMonthLabel(selectedMonth)}
                </span>
                <IconButton
                  type="button"
                  onClick={() => onShiftMonth(1)}
                  aria-label="Próximo mês"
                  className="text-ink-secondary hover:bg-surface-muted-hover"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </IconButton>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold text-ink">
                Resultado do mês
              </span>
              <span
                className={`font-numbers text-2xl font-bold whitespace-nowrap ${
                  monthNetCents >= 0 ? 'text-income-text' : 'text-expense-text'
                }`}
              >
                {mask(formatBRL(monthNetCents, true))}
              </span>
            </div>
            {hasVariationBase && !privacyHidden && (
              <p className="mt-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${
                    resultVariation.deltaCents > 0
                      ? 'bg-income-tint text-income-text'
                      : resultVariation.deltaCents < 0
                        ? 'bg-expense-tint text-expense-text'
                        : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {resultVariation.deltaCents > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : resultVariation.deltaCents < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {resultVariation.deltaCents === 0
                    ? `igual ao resultado de ${monthNamePt(prevMonthKey)}`
                    : `${formatBRL(resultVariation.deltaCents, true)} vs ${monthNamePt(prevMonthKey)}${
                        resultVariation.pct !== null
                          ? ` (${resultVariation.pct > 0 ? '+' : ''}${resultVariation.pct}%)`
                          : ''
                      }`}
                </span>
              </p>
            )}

            {(resultComposition.cardExpenseCents > 0 ||
              resultComposition.pendingExpenseCents > 0) && (
              <p className="mt-1.5 text-xs text-ink-muted">
                {resultComposition.cardExpenseCents > 0 && (
                  <>
                    inclui{' '}
                    <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                      {mask(formatBRL(resultComposition.cardExpenseCents))}
                    </span>{' '}
                    no cartão
                  </>
                )}
                {resultComposition.cardExpenseCents > 0 &&
                  resultComposition.pendingExpenseCents > 0 &&
                  ' · '}
                {resultComposition.pendingExpenseCents > 0 && (
                  <>
                    <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                      {mask(formatBRL(resultComposition.pendingExpenseCents))}
                    </span>{' '}
                    ainda pendentes
                  </>
                )}
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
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
                <span className="block max-w-full font-numbers text-sm sm:text-lg lg:text-base xl:text-lg font-bold text-income-text whitespace-nowrap">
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
                <span className="block max-w-full font-numbers text-sm sm:text-lg lg:text-base xl:text-lg font-bold text-expense-text whitespace-nowrap">
                  {mask(formatBRL(-monthExpenseCents))}
                </span>
              </button>
            </div>
          </div>

          {!privacyHidden && hasMonthMovement && (
            <div className="mt-5 rounded-card bg-surface-muted px-3.5 py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Para agir
              </p>
              {insights.length > 0 ? (
                <ul className="mt-1.5 space-y-1.5">
                  {insights.map((insight) => (
                    <li
                      key={insight.id}
                      className={`text-sm break-words ${
                        insight.tone === 'danger'
                          ? 'font-semibold text-danger-text'
                          : insight.tone === 'warning'
                            ? 'text-ink'
                            : 'text-ink-secondary'
                      }`}
                    >
                      {insight.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-sm text-ink-secondary">
                  Nada fora do ritmo neste mês.
                </p>
              )}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => onOpenNewTransaction('expense')}
              
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Novo lançamento
            </Button>
            <Button variant="secondary"
              type="button"
              onClick={() => onOpenNewTransaction('transfer')}
              className="text-ink-secondary"
            >
              <ArrowLeftRight className="h-4 w-4 text-accent-text" aria-hidden="true" />
              Transferir
            </Button>
          </div>
        </section>
        {/* Onboarding Banner: automatically disappears when any account, card, or record is added */}
        {showOnboarding && (
          <section className="order-2 md:col-span-2 lumen-card relative rounded-control border-2 border-border-ink-soft bg-card p-card sm:p-card-md shadow-xs">
            <IconButton shape="rounded"
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dispensar aviso"
              className="absolute top-2 right-2 text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>

            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 sm:gap-4 pr-7">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-ink">
                  Comece cadastrando sua primeira conta ou cartão
                </h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Assim que você adicionar sua primeira conta bancária ou cartão de crédito, este aviso desaparece automaticamente.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
                <Button variant="solid"
                  type="button"
                  onClick={onOpenNewAccount}
                  
                >
                  <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Criar primeira conta</span>
                </Button>
                <Button variant="secondary"
                  type="button"
                  onClick={onOpenNewCard}
                  className="text-ink"
                >
                  <CardIcon className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
                  <span>Adicionar cartão</span>
                </Button>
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
          className="order-3 md:col-span-2"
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
                  onClick={() => onNavigate('budgets')}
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
                      onClick={() => onNavigate('budgets')}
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
                  onClick={() => onNavigate('budgets')}
                  className="w-full sm:w-auto sm:min-w-72 md:w-full md:min-w-0 mx-auto flex text-ink-secondary"
                >
                  Definir novo planejamento
                </Button>
              </div>
            )}
          </div>
        </section>
        {/* Evolução histórica de 6 meses (realizado, sem projeção) */}
        <section className="order-7 lumen-card rounded-panel bg-card p-card-md sm:p-card-lg shadow-card">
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
      </div>
      <div className="contents lg:flex lg:flex-col lg:gap-6 lg:min-w-0 lumen-stagger">
        {/* Central de avisos (lembretes); some quando não há avisos */}
        <RemindersCard
          reminders={reminders}
          privacyHidden={privacyHidden}
          onAction={onReminderAction}
          onPayCardInvoice={onPayCardInvoiceRequest}
          className="order-4 md:col-span-2"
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
        {/* Balanço mensal: detalhe da evolução (item 6). Sem repetir
            o resultado do hero; ficam barras e comparação mensal. */}
        <section className="order-8">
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
            <Button
              variant={state.accounts.length > 0 ? 'secondary' : 'primary'}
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
              variant={state.cards.length > 0 ? 'secondary' : 'primary'}
              size="md"
              type="button"
              onClick={onOpenNewCard}
              className="mt-4 w-full sm:w-auto sm:min-w-72 md:w-full md:min-w-0 mx-auto flex"
            >
              Adicionar cartão
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
};
