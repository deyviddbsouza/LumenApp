import React, { useState } from 'react';
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpCircle,
  Check,
  CreditCard as CardIcon,
  Landmark,
  Pencil,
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
  getCardOpenInvoiceCents,
  type LumenState,
} from '../../data/lumenRepository';
import { formatBRL, formatDateBR, formatMonthLabel } from '../../utils/formatters';
import { LumenOrb } from '../LumenOrb';
import { CashflowChart } from '../CashflowChart';
import { QuickEntryBar } from '../QuickEntryBar';
import { CategoryDonutChart } from '../CategoryDonutChart';

interface OverviewViewProps {
  user: AuthUser;
  state: LumenState;
  selectedMonth: string;
  projection: CashflowPoint[];
  horizonDays: 30 | 60 | 90;
  privacyHidden: boolean;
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
  projection,
  horizonDays,
  privacyHidden,
  onHorizonChange,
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
    <div className="space-y-6">
      {/* Dominant Strong Banking Brown Statement Hero */}
      <section className="rounded-2xl bg-gradient-to-br from-[#3E1E0C] via-[#5C2E14] to-[#783B17] text-white p-6 shadow-lg shadow-[#3E1E0C]/15">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-medium text-[#F2C88A]">
                Olá, {firstName}
              </span>
              <span className="text-[#F2C88A]/40" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-[#F2E6DA]/80">
                {formatMonthLabel(selectedMonth)}
              </span>
              {user.occupation && (
                <>
                  <span className="text-[#F2C88A]/40" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs text-[#F2E6DA]/80">{user.occupation}</span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#E9C9A1]/80">
                  Patrimônio líquido consolidado
                </p>
                <p className="mt-0.5 font-mono tabular-nums text-3xl sm:text-4xl font-bold tracking-tight">
                  {mask(formatBRL(totalBalanceCents))}
                </p>
              </div>

              <div className="rounded-lg bg-white/10 border border-white/15 px-3 py-1.5 text-xs">
                <span className="text-[#E9C9A1] block text-[10px]">
                  Resultado do mês
                </span>
                <span
                  className={`font-mono font-semibold ${
                    monthNetCents >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {mask(formatBRL(monthNetCents, true))}
                </span>
              </div>
            </div>
          </div>

          {/* Interactive Bank Quick Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenNewTransaction('income')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white text-[#3E1E0C] hover:bg-[#FAF4EC] px-3.5 py-2.5 text-xs font-semibold transition-all shadow-xs cursor-pointer whitespace-nowrap"
            >
              <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>Receita</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenNewTransaction('expense')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white px-3.5 py-2.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowDownCircle className="h-3.5 w-3.5 text-rose-300" aria-hidden="true" />
              <span>Despesa</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenNewTransaction('transfer')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white px-3.5 py-2.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-[#F2C88A]" aria-hidden="true" />
              <span>Transferir</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-black/20 hover:bg-black/30 border border-white/15 text-[#F2C88A] px-3.5 py-2.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
            >
              <UserCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Meu Perfil</span>
            </button>
          </div>
        </div>
      </section>

      {/* Onboarding Banner: automatically disappears when any account, card, or record is added */}
      {showOnboarding && (
        <section className="relative rounded-xl border-2 border-[#5C2E14]/30 bg-white p-5 shadow-xs">
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Dispensar aviso"
            className="absolute top-3.5 right-3.5 p-1 rounded-md text-[#8C6D56] hover:text-[#3E1E0C] hover:bg-[#F5EFE8] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pr-8">
            <div>
              <h3 className="font-display text-base font-bold text-[#2B170C]">
                Comece cadastrando sua primeira conta ou cartão
              </h3>
              <p className="mt-1 text-xs text-[#6B5444]">
                Assim que você adicionar sua primeira conta bancária ou cartão de crédito, este aviso desaparece automaticamente.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onOpenNewAccount}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#5C2E14] hover:bg-[#46220D] px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <Landmark className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Criar primeira conta</span>
              </button>
              <button
                type="button"
                onClick={onOpenNewCard}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD1C4] hover:bg-[#FAF7F3] px-4 py-2 text-xs font-semibold text-[#3E1E0C] transition-colors cursor-pointer whitespace-nowrap"
              >
                <CardIcon className="h-3.5 w-3.5 text-[#5C2E14]" aria-hidden="true" />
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

      {/* Interactive 4-KPI Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          className="text-left rounded-xl border border-[#E6DDD3] bg-white p-5 flex items-center justify-between gap-4 hover:border-[#5C2E14]/50 hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#7A5E4B]">Saldo atual</p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[#2B170C] truncate">
              {mask(formatBRL(totalBalanceCents))}
            </p>
            <p className="mt-1 text-xs text-[#7A5E4B]">
              {state.accounts.length}{' '}
              {state.accounts.length === 1 ? 'conta cadastrada' : 'contas cadastradas'}
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-[#5C2E14]/12 text-[#5C2E14] flex items-center justify-center shrink-0">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenNewTransaction('income')}
          className="text-left rounded-xl border border-[#E6DDD3] bg-white p-5 flex items-center justify-between gap-4 hover:border-emerald-600/40 hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#7A5E4B]">
              Receitas · {formatMonthLabel(selectedMonth)}
            </p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-emerald-700 truncate">
              {mask(formatBRL(monthIncomeCents))}
            </p>
            <p className="mt-1 text-xs text-[#7A5E4B]">
              Clique para adicionar receita
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-emerald-500/15 text-emerald-700 flex items-center justify-center shrink-0">
            <ArrowUpCircle className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenNewTransaction('expense')}
          className="text-left rounded-xl border border-[#E6DDD3] bg-white p-5 flex items-center justify-between gap-4 hover:border-rose-600/40 hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#7A5E4B]">
              Despesas · {formatMonthLabel(selectedMonth)}
            </p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-rose-700 truncate">
              {mask(formatBRL(monthExpenseCents))}
            </p>
            <p className="mt-1 text-xs text-[#7A5E4B]">
              Clique para adicionar despesa
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-rose-500/15 text-rose-700 flex items-center justify-center shrink-0">
            <ArrowDownCircle className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('accounts')}
          className="text-left rounded-xl border border-[#E6DDD3] bg-white p-5 flex items-center justify-between gap-4 hover:border-[#5C2E14]/50 hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#7A5E4B]">Cartão de crédito</p>
            <p className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[#2B170C] truncate">
              {mask(formatBRL(openInvoicesCents))}
            </p>
            <p className="mt-1 text-xs text-[#7A5E4B]">
              {state.cards.length === 0
                ? 'Nenhum cartão cadastrado'
                : `${state.cards.length} ${state.cards.length === 1 ? 'cartão ativo' : 'cartões ativos'}`}
            </p>
          </div>
          <div className="h-11 w-11 rounded-full bg-[#783B17]/15 text-[#783B17] flex items-center justify-center shrink-0">
            <CardIcon className="h-5 w-5" aria-hidden="true" />
          </div>
        </button>
      </div>

      {/* Middle Row: Donut Breakdown + Cashflow Projection */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-5 rounded-xl border border-[#E6DDD3] bg-white p-6 shadow-2xs">
          <CategoryDonutChart
            transactions={monthTransactions}
            onAddExpense={() => onOpenNewTransaction('expense')}
            onSelectCategory={onFilterByCategory}
            privacyHidden={privacyHidden}
          />
        </section>

        <section className="lg:col-span-7 rounded-xl border border-[#E6DDD3] bg-white p-6 shadow-2xs flex flex-col justify-between">
          <CashflowChart
            points={projection}
            horizonDays={horizonDays}
            onHorizonChange={onHorizonChange}
            privacyHidden={privacyHidden}
          />
          <div className="mt-4 pt-4 border-t border-[#EFE7DE] flex flex-wrap items-center justify-between gap-3 text-xs text-[#7A5E4B]">
            <span>
              Saldo projetado em {horizonDays} dias:{' '}
              <strong className="font-mono tabular-nums text-[#2B170C]">
                {mask(
                  projection.length > 0
                    ? formatBRL(projection[projection.length - 1].balanceCents)
                    : formatBRL(totalBalanceCents)
                )}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('budgets')}
              className="inline-flex items-center gap-1.5 font-semibold text-[#5C2E14] hover:underline cursor-pointer"
            >
              <span>Orçamentos e Metas</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      {/* Bottom Row: Month Ledger + Núcleo Lumen & Pendências */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 rounded-xl border border-[#E6DDD3] bg-white p-6 shadow-2xs">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#EFE7DE]">
            <div>
              <h3 className="font-display text-base font-bold text-[#2B170C]">
                Transações de {formatMonthLabel(selectedMonth)}
              </h3>
              <p className="text-xs text-[#7A5E4B]">
                Efetive, edite ou exclua qualquer lançamento diretamente
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenNewTransaction('expense')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#5C2E14] hover:text-[#3E1E0C] cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-semibold text-[#5C2E14] hover:underline cursor-pointer whitespace-nowrap"
              >
                Ver todas
              </button>
            </div>
          </div>

          {recentMonthTx.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-semibold text-[#3E2B1E]">
                Nenhuma transação registrada em {formatMonthLabel(selectedMonth)}
              </p>
              <p className="mt-1 text-xs text-[#7A5E4B]">
                Adicione receitas, despesas ou compras no cartão para acompanhar seu mês.
              </p>
              <button
                type="button"
                onClick={() =>
                  state.accounts.length === 0 && state.cards.length === 0
                    ? onOpenNewAccount()
                    : onOpenNewTransaction('expense')
                }
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#5C2E14] hover:bg-[#46220D] px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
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
            <div className="divide-y divide-[#F3ECE4]">
              {recentMonthTx.map((tx) => {
                const acc = state.accounts.find((a) => a.id === tx.accountId);
                const card = tx.cardId
                  ? state.cards.find((c) => c.id === tx.cardId)
                  : undefined;

                return (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-3 text-sm hover:bg-[#FAF7F3] px-2 -mx-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#231710] truncate">
                        {tx.title}
                      </p>
                      <p className="text-xs text-[#7A5E4B] truncate">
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
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono tabular-nums text-sm font-semibold ${
                          tx.type === 'income'
                            ? 'text-emerald-700'
                            : tx.type === 'transfer'
                            ? 'text-[#783B17]'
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
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onTogglePaid(tx.id)}
                          title={
                            tx.status === 'paid'
                              ? 'Marcar como pendente'
                              : 'Marcar como efetivado'
                          }
                          aria-label={`Alternar status de ${tx.title}`}
                          className={`p-1.5 rounded-md cursor-pointer ${
                            tx.status === 'paid'
                              ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                              : 'text-[#8C6D56] hover:text-emerald-700 hover:bg-[#EFE7DE]'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label={`Editar ${tx.title}`}
                          className="p-1.5 rounded-md text-[#8C6D56] hover:text-[#5C2E14] hover:bg-[#EFE7DE] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          aria-label={`Excluir ${tx.title}`}
                          className="p-1.5 rounded-md text-[#8C6D56] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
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

        <section className="lg:col-span-5 rounded-xl border border-[#E6DDD3] bg-white p-6 shadow-2xs flex flex-col justify-between gap-5">
          <div className="flex flex-col items-center">
            <LumenOrb
              healthRatio={healthRatio}
              liquidBalanceCents={totalBalanceCents}
              runwayMonths={runwayMonths}
              privacyHidden={privacyHidden}
            />
          </div>

          <div className="pt-4 border-t border-[#EFE7DE]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-[#3E2B1E]">
                Pendências em aberto ({pendingTx.length})
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('transactions')}
                className="text-xs font-semibold text-[#5C2E14] hover:underline cursor-pointer"
              >
                Gerenciar
              </button>
            </div>
            {pendingTx.length === 0 ? (
              <p className="text-xs text-[#7A5E4B]">
                Nenhuma conta ou fatura pendente no momento.
              </p>
            ) : (
              <div className="divide-y divide-[#F3ECE4]">
                {pendingTx.slice(0, 3).map((tx) => (
                  <div
                    key={tx.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-[#3E2B1E] truncate">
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
