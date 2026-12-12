import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpCircle,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  CreditCard as CardIcon,
  Landmark,
  Pencil,
  ReceiptText,
  Scale,
  Plus,
  Trash2,
  UserCircle,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CashflowPoint,
  ParsedQuickEntry,
  SectionId,
  Transaction,
} from '../../types/lumen';
import type { AuthUser } from '../../data/apiClient';
import {
  getAccountBalanceCents,
  getBudgetSpentCents,
  getCardOpenInvoiceCents,
  type LumenState,
} from '../../data/lumenRepository';
import { formatBRL, formatDateBR, formatMonthLabel } from '../../utils/formatters';
import { LumenOrb } from '../LumenOrb';
import { QuickEntryBar } from '../QuickEntryBar';
import { CategoryDonutChart } from '../CategoryDonutChart';

interface OverviewViewProps {
  user: AuthUser;
  state: LumenState;
  selectedMonth: string;
  projection: CashflowPoint[];
  horizonDays: 30 | 60 | 90;
  privacyHidden: boolean;
  onTogglePrivacy: () => void;
  onHorizonChange: (days: 30 | 60 | 90) => void;
  onQuickCommit: (entry: ParsedQuickEntry) => void;
  onNavigate: (section: SectionId) => void;
  onFilterByCategory: (category: string) => void;
  onOpenNewTransaction: (mode?: 'expense' | 'income' | 'card' | 'transfer') => void;
  onEditTransaction: (tx: Transaction) => void;
  onTogglePaid: (id: string) => void;
  onDeleteTransaction: (id: string) => void;
  onOpenNewAccount: () => void;
  onOpenNewCard: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  user,
  state,
  selectedMonth,
  privacyHidden,
  onTogglePrivacy,
  onQuickCommit,
  onNavigate,
  onFilterByCategory,
  onOpenNewTransaction,
  onEditTransaction,
  onTogglePaid,
  onDeleteTransaction,
  onOpenNewAccount,
  onOpenNewCard,
}) => {
  const [bannerDismissed, setBannerDismissed] = useState(false);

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

  const monthNetCents = monthIncomeCents - monthExpenseCents;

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

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Balance hero, Mobills-inspired: month, big balance, income/expense */}
      <section className="rounded-3xl bg-white px-5 py-6 sm:px-8 sm:py-8 shadow-sm shadow-slate-900/5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="h-10 w-10 rounded-full flex items-center justify-center text-white text-xs font-display font-bold shrink-0"
              style={{ backgroundColor: user.avatarColor || '#0F172A' }}
              aria-hidden="true"
            >
              {firstName.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#0F172A] truncate">
                Olá, {firstName}
              </p>
              <p className="text-xs text-[#64748B] truncate">
                {formatMonthLabel(selectedMonth)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            aria-label="Meu perfil"
            className="p-2 rounded-full text-[#B45309] hover:bg-amber-50 cursor-pointer shrink-0"
          >
            <UserCircle className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 text-center">
          <p className="text-sm text-[#64748B]">Saldo atual em contas</p>
          <p className="mt-1 font-display tabular-nums text-4xl sm:text-5xl font-bold tracking-tight text-[#0F172A]">
            {mask(formatBRL(totalBalanceCents))}
          </p>
          <button
            type="button"
            onClick={onTogglePrivacy}
            aria-label={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
            className="mt-2 inline-flex p-1.5 rounded-full text-[#334155] hover:bg-[#F1F5F9] cursor-pointer"
          >
            {privacyHidden ? (
              <EyeOff className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Eye className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 max-w-md mx-auto">
          <button
            type="button"
            onClick={() => onOpenNewTransaction('income')}
            className="flex items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-emerald-50 transition-colors cursor-pointer"
          >
            <span className="h-11 w-11 rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0">
              <ArrowUp className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-[#64748B]">Receitas</span>
              <span className="block font-mono tabular-nums text-base sm:text-lg font-bold text-emerald-600 truncate">
                {mask(formatBRL(monthIncomeCents))}
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNewTransaction('expense')}
            className="flex items-center gap-3 rounded-2xl px-3 py-2 text-left hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <span className="h-11 w-11 rounded-full bg-rose-500 text-white flex items-center justify-center shrink-0">
              <ArrowDown className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-[#64748B]">Despesas</span>
              <span className="block font-mono tabular-nums text-base sm:text-lg font-bold text-rose-600 truncate">
                {mask(formatBRL(monthExpenseCents))}
              </span>
            </span>
          </button>
        </div>

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => onOpenNewTransaction('expense')}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-5 py-2.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Novo lançamento
          </button>
          <button
            type="button"
            onClick={() => onOpenNewTransaction('transfer')}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] hover:bg-[#F8FAFC] px-5 py-2.5 text-xs font-semibold text-[#334155] transition-colors cursor-pointer"
          >
            <ArrowLeftRight className="h-4 w-4 text-[#B45309]" aria-hidden="true" />
            Transferir
          </button>
        </div>
      </section>

      {/* Accounts list */}
      <section>
        <div className="flex items-center justify-between px-1 mb-2.5">
          <h2 className="text-sm font-semibold text-[#475569]">Contas</h2>
          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#B45309] hover:underline cursor-pointer"
          >
            Ver todas
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="rounded-3xl bg-white p-5 shadow-sm shadow-slate-900/5">
          {state.accounts.length === 0 ? (
            <p className="text-sm text-[#64748B] text-center py-2">
              Nenhuma conta cadastrada ainda.
            </p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {state.accounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="w-full flex items-center gap-3 py-3 text-left cursor-pointer"
                >
                  <span className="h-10 w-10 rounded-xl border border-amber-200 text-[#B45309] flex items-center justify-center shrink-0">
                    <Wallet className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-[#0F172A] truncate">
                      {acc.name}
                    </span>
                    <span className="block font-mono tabular-nums text-sm font-semibold text-emerald-600">
                      {mask(
                        formatBRL(getAccountBalanceCents(acc, state.transactions))
                      )}
                    </span>
                  </span>
                  <Plus className="h-5 w-5 text-[#B45309] shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onOpenNewAccount}
            className="mt-4 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-amber-400 hover:bg-amber-300 px-6 py-3 text-sm font-bold text-slate-950 transition-colors cursor-pointer"
          >
            Adicionar conta
          </button>
          <div className="mt-4 pt-4 border-t border-[#F1F5F9] flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0F172A]">Total</span>
            <span className="font-mono tabular-nums text-sm font-bold text-[#0F172A]">
              {mask(formatBRL(totalBalanceCents))}
            </span>
          </div>
        </div>
      </section>

      {/* Credit cards list */}
      <section>
        <div className="flex items-center justify-between px-1 mb-2.5">
          <h2 className="text-sm font-semibold text-[#475569]">
            Cartões de crédito
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('accounts')}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#B45309] hover:underline cursor-pointer"
          >
            Ver todos
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="rounded-3xl bg-white p-5 shadow-sm shadow-slate-900/5">
          {state.cards.length === 0 ? (
            <div className="text-center py-3">
              <CardIcon className="h-8 w-8 text-[#94A3B8] mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm text-[#64748B]">
                Você ainda não tem cartões de crédito cadastrados.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {state.cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="w-full flex items-center gap-3 py-3 text-left cursor-pointer"
                >
                  <span className="h-10 w-10 rounded-xl border border-amber-200 text-[#B45309] flex items-center justify-center shrink-0">
                    <CardIcon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-[#0F172A] truncate">
                      {card.issuer} {card.name}
                    </span>
                    <span className="block text-xs text-[#64748B]">
                      Fatura atual:{' '}
                      <span className="font-mono tabular-nums font-semibold text-rose-600">
                        {mask(
                          formatBRL(getCardOpenInvoiceCents(card, state.transactions))
                        )}
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#94A3B8] shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onOpenNewCard}
            className="mt-4 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-amber-400 hover:bg-amber-300 px-6 py-3 text-sm font-bold text-slate-950 transition-colors cursor-pointer"
          >
            Adicionar cartão
          </button>
        </div>
      </section>

      {/* Onboarding Banner: automatically disappears when any account, card, or record is added */}
      {showOnboarding && (
        <section className="relative rounded-xl border-2 border-[#0F172A]/30 bg-white p-4 sm:p-5 shadow-xs">
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dispensar aviso"
            className="absolute top-3 right-3 p-1.5 rounded-md text-[#94A3B8] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-4 pr-7">
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A]">
                Comece cadastrando sua primeira conta ou cartão
              </h3>
              <p className="mt-1 text-xs text-[#64748B]">
                Assim que você adicionar sua primeira conta bancária ou cartão de crédito, este aviso desaparece automaticamente.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenNewAccount}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Criar primeira conta</span>
              </button>
              <button
                type="button"
                onClick={onOpenNewCard}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] px-4 py-2 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
              >
                <CardIcon className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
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

      {/* Despesas por categoria */}
      <section className="rounded-3xl bg-white p-5 sm:p-6 shadow-sm shadow-slate-900/5">
        <CategoryDonutChart
          transactions={monthTransactions}
          onAddExpense={() => onOpenNewTransaction('expense')}
          onSelectCategory={onFilterByCategory}
          privacyHidden={privacyHidden}
        />
      </section>

      {/* Planejamento mensal */}
      <section>
        <div className="flex items-center justify-between px-1 mb-2.5">
          <h2 className="text-sm font-semibold text-[#475569]">
            Planejamento mensal
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('budgets')}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#B45309] hover:underline cursor-pointer"
          >
            Ver planejamento
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        <div className="rounded-3xl bg-white p-5 sm:p-6 shadow-sm shadow-slate-900/5">
          {state.budgets.length === 0 ? (
            <div className="text-center py-3">
              <ReceiptText
                className="h-10 w-10 text-[#0F172A] mx-auto mb-3"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-[#0F172A] max-w-sm mx-auto">
                Você ainda não possui um planejamento definido para este mês.
              </p>
              <p className="mt-2 text-xs text-[#64748B]">
                Defina limites por categoria e acompanhe seus gastos de perto.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="mt-5 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-amber-400 hover:bg-amber-300 px-6 py-3 text-sm font-bold text-slate-950 transition-colors cursor-pointer"
              >
                Definir novo planejamento
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {state.budgets.slice(0, 4).map((budget) => {
                const spent = getBudgetSpentCents(
                  budget.category,
                  selectedMonth,
                  state.transactions
                );
                const ratio =
                  budget.limitCents > 0
                    ? Math.min(1, spent / budget.limitCents)
                    : 0;
                const over = spent > budget.limitCents;
                return (
                  <button
                    key={budget.id}
                    type="button"
                    onClick={() => onNavigate('budgets')}
                    className="w-full text-left cursor-pointer"
                  >
                    <span className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold text-[#0F172A] truncate">
                        {budget.category}
                      </span>
                      <span className="font-mono tabular-nums text-xs text-[#64748B] shrink-0">
                        <span
                          className={
                            over
                              ? 'font-bold text-rose-600'
                              : 'font-bold text-[#0F172A]'
                          }
                        >
                          {mask(formatBRL(spent))}
                        </span>{' '}
                        de {mask(formatBRL(budget.limitCents))}
                      </span>
                    </span>
                    <span className="mt-1.5 block h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
                      <span
                        className={`block h-full rounded-full ${
                          over ? 'bg-rose-500' : 'bg-amber-400'
                        }`}
                        style={{ width: `${Math.round(ratio * 100)}%` }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Balanço mensal */}
      <section>
        <div className="flex items-center justify-between px-1 mb-2.5">
          <h2 className="text-sm font-semibold text-[#475569]">
            Balanço mensal
          </h2>
          <span className="text-xs text-[#64748B]">
            {formatMonthLabel(selectedMonth)}
          </span>
        </div>
        <div className="rounded-3xl bg-white p-5 sm:p-6 shadow-sm shadow-slate-900/5">
          {monthIncomeCents === 0 && monthExpenseCents === 0 ? (
            <div className="text-center py-3">
              <Scale
                className="h-10 w-10 text-[#0F172A] mx-auto mb-3"
                aria-hidden="true"
              />
              <p className="text-sm font-semibold text-[#0F172A] max-w-sm mx-auto">
                Nenhuma movimentação neste mês ainda.
              </p>
              <p className="mt-2 text-xs text-[#64748B]">
                Lance suas receitas e despesas para ver o balanço do mês.
              </p>
              <button
                type="button"
                onClick={() => onOpenNewTransaction('expense')}
                className="mt-5 w-full sm:w-auto sm:min-w-72 mx-auto flex items-center justify-center rounded-full bg-amber-400 hover:bg-amber-300 px-6 py-3 text-sm font-bold text-slate-950 transition-colors cursor-pointer"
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
                  bar: 'bg-emerald-500',
                  text: 'text-emerald-600',
                },
                {
                  label: 'Despesas',
                  cents: monthExpenseCents,
                  bar: 'bg-rose-500',
                  text: 'text-rose-600',
                },
              ].map((row) => {
                const max = Math.max(monthIncomeCents, monthExpenseCents, 1);
                return (
                  <div key={row.label}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="font-semibold text-[#0F172A]">
                        {row.label}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-bold ${row.text}`}
                      >
                        {mask(formatBRL(row.cents))}
                      </span>
                    </div>
                    <div className="mt-1.5 h-2.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.bar}`}
                        style={{
                          width: `${Math.round((row.cents / max) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="pt-4 border-t border-[#F1F5F9] flex items-center justify-between">
                <span className="text-sm font-semibold text-[#0F172A]">
                  Resultado do mês
                </span>
                <span
                  className={`font-mono tabular-nums text-base font-bold ${
                    monthNetCents >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {mask(formatBRL(monthNetCents, true))}
                </span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Bottom Row: Month Ledger + Núcleo Lumen & Pendências */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-stretch">
        <section className="lg:col-span-7 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-6 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold text-[#0F172A]">
                Transações de {formatMonthLabel(selectedMonth)}
              </h3>
              <p className="text-xs text-[#64748B]">
                Efetive, edite ou exclua qualquer lançamento diretamente
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onOpenNewTransaction('expense')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F172A] hover:text-[#0F172A] cursor-pointer whitespace-nowrap py-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-semibold text-[#0F172A] hover:underline cursor-pointer whitespace-nowrap py-1"
              >
                Ver todas
              </button>
            </div>
          </div>

          {recentMonthTx.length === 0 ? (
            <div className="py-10 sm:py-12 text-center">
              <p className="text-sm font-semibold text-[#1E293B]">
                Nenhuma transação registrada em {formatMonthLabel(selectedMonth)}
              </p>
              <p className="mt-1 text-xs text-[#64748B]">
                Adicione receitas, despesas ou compras no cartão para acompanhar seu mês.
              </p>
              <button
                type="button"
                onClick={() =>
                  state.accounts.length === 0 && state.cards.length === 0
                    ? onOpenNewAccount()
                    : onOpenNewTransaction('expense')
                }
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {state.accounts.length === 0 && state.cards.length === 0
                    ? 'Criar primeira conta'
                    : 'Registrar transação'}
                </span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {recentMonthTx.map((tx) => {
                const acc = state.accounts.find((a) => a.id === tx.accountId);
                const card = tx.cardId
                  ? state.cards.find((c) => c.id === tx.cardId)
                  : undefined;

                const metaLine = (
                  <p className="text-xs text-[#64748B] truncate">
                    {tx.category} ·{' '}
                    {card
                      ? `${card.issuer} ${card.name}`
                      : acc?.institution ?? 'Conta'}{' '}
                    · {formatDateBR(tx.date)}
                    {tx.status === 'pending' && (
                      <>
                        {' '}
                        ·{' '}
                        <span className="text-amber-700 font-medium">
                          {tx.cardId ? 'Na fatura' : 'Pendente'}
                        </span>
                      </>
                    )}
                  </p>
                );

                const amountDisplay = (
                  <span
                    className={`font-mono tabular-nums text-sm font-semibold whitespace-nowrap ${
                      tx.type === 'income'
                        ? 'text-emerald-700'
                        : tx.type === 'transfer'
                        ? 'text-[#0F172A]'
                        : 'text-rose-700'
                    }`}
                  >
                    {mask(
                      formatBRL(
                        tx.type === 'income' ? tx.amountCents : -tx.amountCents,
                        true
                      )
                    )}
                  </span>
                );

                const actionButtons = (
                  <div className="inline-flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTogglePaid(tx.id)}
                      title={
                        tx.status === 'paid'
                          ? 'Marcar como pendente'
                          : 'Marcar como efetivado'
                      }
                      aria-label={`Alternar status de ${tx.title}`}
                      className={`p-2 sm:p-1.5 rounded-md cursor-pointer ${
                        tx.status === 'paid'
                          ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                          : 'text-[#94A3B8] hover:text-emerald-700 hover:bg-[#F1F5F9]'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditTransaction(tx)}
                      aria-label={`Editar ${tx.title}`}
                      className="p-2 sm:p-1.5 rounded-md text-[#94A3B8] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTransaction(tx.id)}
                      aria-label={`Excluir ${tx.title}`}
                      className="p-2 sm:p-1.5 rounded-md text-[#94A3B8] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                );

                return (
                  <div
                    key={tx.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 text-sm hover:bg-[#F8FAFC] sm:px-2 sm:-mx-2 rounded-lg transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3 sm:block min-w-0 flex-1">
                      <p className="font-semibold text-[#0F172A] truncate">
                        {tx.title}
                      </p>
                      <div className="sm:hidden shrink-0">{amountDisplay}</div>
                      <div className="hidden sm:block mt-0.5">{metaLine}</div>
                    </div>

                    <div className="flex sm:hidden items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">{metaLine}</div>
                      {actionButtons}
                    </div>

                    <div className="hidden sm:flex items-center gap-3 shrink-0">
                      {amountDisplay}
                      {actionButtons}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-6 shadow-2xs flex flex-col justify-between gap-5">
          <div className="flex flex-col items-center">
            <LumenOrb
              healthRatio={healthRatio}
              liquidBalanceCents={totalBalanceCents}
              runwayMonths={runwayMonths}
              privacyHidden={privacyHidden}
            />
          </div>

          <div className="pt-4 border-t border-[#F1F5F9]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-[#1E293B]">
                Pendências em aberto ({pendingTx.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-semibold text-[#0F172A] hover:underline cursor-pointer"
              >
                Gerenciar
              </button>
            </div>
            {pendingTx.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                Nenhuma conta ou fatura pendente no momento.
              </p>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {pendingTx.slice(0, 3).map((tx) => (
                  <div
                    key={tx.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#1E293B] truncate">
                      {tx.title} · {formatDateBR(tx.date)}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-amber-700 shrink-0">
                      {mask(formatBRL(tx.amountCents))}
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
