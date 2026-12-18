import React, { useMemo, useState } from 'react';
import { CreditCard as CardIcon, Landmark, X } from 'lucide-react';
import { Button, IconButton } from '../ui/Button';
import type { ParsedQuickEntry, SectionId } from '../../types/lumen';
import type { AuthUser } from '../../data/apiClient';
import {
  getCardInvoiceSummary,
  type LumenState,
} from '../../data/lumenRepository';
import {
  buildDashboardInsights,
  computeAccountBalancesCents,
  monthResultComposition,
  monthResultVariation,
  pendingAccountTotalsCents,
  previousMonthKey,
} from '../../utils/dashboardInsights';
import { budgetsForMonth } from '../../utils/planningInsights';
import { getTodayISO } from '../../utils/formatters';
import { QuickEntryBar } from '../QuickEntryBar';
import { RemindersCard } from '../RemindersCard';
import type { Reminder } from '../../utils/reminders';
import { CategoryDonutChart } from '../CategoryDonutChart';
import { MonthlyEvolutionChart } from '../MonthlyEvolutionChart';
import { ErrorBoundary } from '../ErrorBoundary';
import { useCountUp } from '../useCountUp';
import { isBalanceAdjustmentTx } from '../../utils/balanceAdjustment';
import { BalanceHero } from './overview/BalanceHero';
import { KpiStrip } from './overview/KpiStrip';
import {
  AccountsSummary,
  CardsSummary,
  MonthlyBalance,
  PlanningSummary,
} from './overview/OverviewSections';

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
    // Faixa de indicadores primeiro (irmã antes das colunas, sem
    // classe de ordem). Depois, ordem de leitura pedida: 1 saldo e
    // resumo, 2 ações rápidas (lançamento rápido; Novo
    // lançamento/Transferir já estão no hero), 3 alertas (avisos),
    // 4 planejamento, 5 despesas por categoria, 6 evolução (com o
    // balanço como detalhe logo depois, sem repetir o resultado que
    // já está no hero), 7 contas e cartões. O banner de primeiros
    // passos (só sem nenhum registro) fica entre o saldo e as
    // ações: para quem já usa, a sequência é exatamente 1→7.
    // Mobile: coluna única nessa ordem (wrappers em
    // display:contents + ordem nos cards). Tablet (md): grade de
    // 2 colunas lida por linha na mesma ordem (indicadores, saldo,
    // ações rápidas e alertas em largura cheia;
    // planejamento+categorias, evolução+balanço e contas+cartões
    // em pares).
    // A partir de lg: indicadores em largura cheia no topo e duas
    // colunas rebalanceadas — principal com saldo, ações rápidas,
    // planejamento e evolução (gráfico largo); lateral com alertas
    // no topo (visíveis sem rolar), categorias, balanço, contas e
    // cartões. Sem mudar cor/raio/fonte.
    <div className="flex flex-col gap-4 sm:gap-6 md:grid md:grid-cols-2 md:items-start lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
      {/* Indicadores do mês: irmão antes das duas colunas, sem
          classe de ordem — aparece primeiro em qualquer
          breakpoint e ocupa a largura cheia no tablet/desktop.
          Sem nenhum registro a faixa seria só estados vazios e o
          banner de primeiros passos já guia — ela aparece com o
          primeiro registro. */}
      {hasAnyRecord && (
        <KpiStrip
          effectiveBudgets={effectiveBudgets}
          cardInvoices={cardInvoices}
          goals={state.goals}
          goalContributions={state.goalContributions ?? []}
          accountBalances={accountBalances}
          accountsCount={state.accounts.length}
          reminders={reminders}
          todayISO={getTodayISO()}
          privacyHidden={privacyHidden}
          mask={mask}
          onNavigate={onNavigate}
        />
      )}
      <div className="contents lg:flex lg:flex-col lg:gap-6 lg:min-w-0 lumen-stagger">
        {/* Balance hero, Mobills-inspired: month, big balance, income/expense */}
        <BalanceHero
          user={user}
          firstName={firstName}
          accountsCount={state.accounts.length}
          privacyHidden={privacyHidden}
          onTogglePrivacy={onTogglePrivacy}
          onNavigateProfile={() => onNavigate('profile')}
          totalBalanceCents={totalBalanceCents}
          animatedBalanceCents={animatedBalanceCents}
          pendingTotals={pendingTotals}
          selectedMonth={selectedMonth}
          onShiftMonth={onShiftMonth}
          monthNetCents={monthNetCents}
          hasVariationBase={hasVariationBase}
          resultVariation={resultVariation}
          prevMonthKey={prevMonthKey}
          resultComposition={resultComposition}
          monthIncomeCents={monthIncomeCents}
          monthExpenseCents={monthExpenseCents}
          onViewTransactionsByType={onViewTransactionsByType}
          insights={insights}
          hasMonthMovement={hasMonthMovement}
          onOpenNewTransaction={onOpenNewTransaction}
          mask={mask}
        />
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
        <PlanningSummary
          effectiveBudgets={effectiveBudgets}
          privacyHidden={privacyHidden}
          mask={mask}
          onNavigateBudgets={() => onNavigate('budgets')}
        />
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
        <MonthlyBalance
          selectedMonth={selectedMonth}
          monthIncomeCents={monthIncomeCents}
          monthExpenseCents={monthExpenseCents}
          prevIncomeCents={prevIncomeCents}
          prevExpenseCents={prevExpenseCents}
          prevMonthKey={prevMonthKey}
          privacyHidden={privacyHidden}
          mask={mask}
          onOpenNewTransaction={onOpenNewTransaction}
        />
        <AccountsSummary
          accounts={state.accounts}
          accountBalances={accountBalances}
          totalBalanceCents={totalBalanceCents}
          mask={mask}
          onNavigateAccounts={() => onNavigate('accounts')}
          onOpenNewAccount={onOpenNewAccount}
        />
        <CardsSummary
          cards={state.cards}
          cardInvoices={cardInvoices}
          privacyHidden={privacyHidden}
          mask={mask}
          onNavigateAccounts={() => onNavigate('accounts')}
          onOpenNewCard={onOpenNewCard}
        />
      </div>
    </div>
  );
};
