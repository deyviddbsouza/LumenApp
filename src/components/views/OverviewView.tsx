import React from 'react';
import {
  ArrowDownCircle,
  ArrowRight,
  ArrowUpCircle,
  CreditCard as CardIcon,
  Landmark,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  CashflowPoint,
  ParsedQuickEntry,
  SectionId,
  Transaction,
} from '../../types/lumen';
import {
  getAccountBalanceCents,
  getCardOpenInvoiceCents,
  type LumenState,
} from '../../data/lumenRepository';
import { formatBRL, formatDateBR, formatMonthLabel } from '../../utils/formatters';
import { LumenOrb } from '../LumenOrb';
import { CashflowChart } from '../CashflowChart';
import { QuickEntryBar } from '../QuickEntryBar';
import { CategoryDonutChart } from '../CategoryDonutChart';

interface OverviewViewProps {
  state: LumenState;
  selectedMonth: string;
  projection: CashflowPoint[];
  horizonDays: 30 | 60 | 90;
  onHorizonChange: (days: 30 | 60 | 90) => void;
  onQuickCommit: (entry: ParsedQuickEntry) => void;
  onNavigate: (section: SectionId) => void;
  onOpenNewTransaction: (mode?: 'expense' | 'income' | 'card' | 'transfer') => void;
  onEditTransaction: (tx: Transaction) => void;
  onDeleteTransaction: (id: string) => void;
  onOpenNewAccount: () => void;
  onOpenNewCard: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  selectedMonth,
  projection,
  horizonDays,
  onHorizonChange,
  onQuickCommit,
  onNavigate,
  onOpenNewTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onOpenNewAccount,
  onOpenNewCard,
}) => {
  const totalBalanceCents = state.accounts.reduce(
    (sum, acc) => sum + getAccountBalanceCents(acc, state.transactions),
    0
  );

  const monthTransactions = state.transactions.filter((tx) =>
    tx.date.startsWith(selectedMonth)
  );

  const monthIncomeCents = monthTransactions
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + tx.amountCents, 0);

  const monthExpenseCents = monthTransactions
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.amountCents, 0);

  const openInvoicesCents = state.cards.reduce(
    (sum, c) => sum + getCardOpenInvoiceCents(c, state.transactions),
    0
  );

  const monthlyBurn = Math.max(100000, monthExpenseCents);
  const runwayMonths = totalBalanceCents > 0 ? totalBalanceCents / monthlyBurn : 0;
  const healthRatio =
    state.accounts.length === 0
      ? 0.5
      : Math.min(1, Math.max(0.15, runwayMonths / 12));

  const recentMonthTx = [...monthTransactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  const pendingTx = [...state.transactions]
    .filter((tx) => tx.status === 'pending')
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  const isBrandNewSystem =
    state.accounts.length === 0 &&
    state.cards.length === 0 &&
    state.transactions.length === 0;

  return (
    <div className="space-y-6">
      {/* Clean Onboarding Banner when system has zero records */}
      {isBrandNewSystem && (
        <section className="rounded-xl border border-violet-200 dark:border-violet-500/30 bg-white dark:bg-[#0D111A] p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Sistema zerado e pronto para suas finanças reais
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Cadastre sua primeira conta bancária ou carteira, adicione cartões de crédito e comece a registrar suas receitas e despesas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenNewAccount}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Criar primeira conta</span>
              </button>
              <button
                type="button"
                onClick={onOpenNewCard}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                <CardIcon className="h-3.5 w-3.5" aria-hidden="true" />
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
      />

      {/* Mobills-Signature 4-KPI Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 flex items-center justify-between gap-4 hover:border-sky-500/40 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Saldo atual
            </p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white truncate">
              {formatBRL(totalBalanceCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {state.accounts.length}{' '}
              {state.accounts.length === 1 ? 'conta cadastrada' : 'contas cadastradas'}
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenNewTransaction('income')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 flex items-center justify-between gap-4 hover:border-emerald-500/40 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Receitas · {formatMonthLabel(selectedMonth)}
            </p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-emerald-600 dark:text-emerald-400 truncate">
              {formatBRL(monthIncomeCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Clique para adicionar receita
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <ArrowUpCircle className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenNewTransaction('expense')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 flex items-center justify-between gap-4 hover:border-rose-500/40 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Despesas · {formatMonthLabel(selectedMonth)}
            </p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-rose-600 dark:text-rose-400 truncate">
              {formatBRL(monthExpenseCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Clique para adicionar despesa
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <ArrowDownCircle className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 flex items-center justify-between gap-4 hover:border-violet-500/40 transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Cartão de crédito
            </p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white truncate">
              {formatBRL(openInvoicesCents)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {state.cards.length === 0
                ? 'Nenhum cartão cadastrado'
                : `${state.cards.length} ${state.cards.length === 1 ? 'cartão ativo' : 'cartões ativos'}`}
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
            <CardIcon className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* Middle Row: Mobills Donut Breakdown + Technological Cashflow Projection & Lumen Core */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6">
          <CategoryDonutChart
            transactions={monthTransactions}
            onAddExpense={() => onOpenNewTransaction('expense')}
          />
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 flex flex-col justify-between">
          <CashflowChart
            points={projection}
            horizonDays={horizonDays}
            onHorizonChange={onHorizonChange}
          />
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>
              Saldo projetado em {horizonDays} dias:{' '}
              <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                {projection.length > 0
                  ? formatBRL(projection[projection.length - 1].balanceCents)
                  : formatBRL(totalBalanceCents)}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('budgets')}
              className="inline-flex items-center gap-1.5 font-medium text-violet-600 dark:text-violet-400 hover:underline cursor-pointer"
            >
              <span>Orçamentos e Metas</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      {/* Bottom Row: Month Ledger + Núcleo Lumen & Pendências */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800/80">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Transações de {formatMonthLabel(selectedMonth)}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Edite ou exclua qualquer lançamento diretamente
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenNewTransaction('expense')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                Ver todas
              </button>
            </div>
          </div>

          {recentMonthTx.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Nenhuma transação registrada em {formatMonthLabel(selectedMonth)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Adicione receitas, despesas ou compras no cartão para acompanhar seu mês.
              </p>
              <button
                type="button"
                onClick={() =>
                  state.accounts.length === 0
                    ? onOpenNewAccount()
                    : onOpenNewTransaction('expense')
                }
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {state.accounts.length === 0
                    ? 'Criar primeira conta'
                    : 'Registrar transação'}
                </span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {recentMonthTx.map((tx) => {
                const acc = state.accounts.find((a) => a.id === tx.accountId);
                const card = tx.cardId
                  ? state.cards.find((c) => c.id === tx.cardId)
                  : undefined;

                return (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {tx.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {tx.category} ·{' '}
                        {card
                          ? `${card.issuer} ${card.name}`
                          : acc?.institution ?? 'Conta'}{' '}
                        · {formatDateBR(tx.date)}
                        {tx.status === 'pending' && (
                          <>
                            {' '}
                            ·{' '}
                            <span className="text-amber-600 dark:text-amber-400">
                              {tx.cardId ? 'Na fatura' : 'Pendente'}
                            </span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono tabular-nums text-sm font-medium ${
                          tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : tx.type === 'transfer'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatBRL(
                          tx.type === 'income' ? tx.amountCents : -tx.amountCents,
                          true
                        )}
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label={`Editar ${tx.title}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          aria-label={`Excluir ${tx.title}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 flex flex-col justify-between gap-5">
          <div className="flex flex-col items-center">
            <LumenOrb
              healthRatio={healthRatio}
              liquidBalanceCents={totalBalanceCents}
              runwayMonths={runwayMonths}
            />
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Pendências em aberto ({pendingTx.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs text-violet-600 dark:text-violet-400 hover:underline cursor-pointer"
              >
                Gerenciar
              </button>
            </div>
            {pendingTx.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nenhuma conta ou fatura pendente no momento.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {pendingTx.slice(0, 3).map((tx) => (
                  <div
                    key={tx.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-slate-700 dark:text-slate-300 truncate">
                      {tx.title} · {formatDateBR(tx.date)}
                    </span>
                    <span className="font-mono tabular-nums font-medium text-amber-600 dark:text-amber-400 shrink-0">
                      {formatBRL(tx.amountCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
