import React, { useState } from 'react';
import {
  CreditCard as CardIcon,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  getAccountBalanceCents,
  getCardOpenInvoiceCents,
  type LumenState,
} from '../../data/lumenRepository';
import type { Account, CreditCard, Subscription } from '../../types/lumen';
import { formatBRL, formatFullDateBR } from '../../utils/formatters';

interface AccountsAndCardsViewProps {
  state: LumenState;
  onAddAccount: () => void;
  onEditAccount: (acc: Account) => void;
  onDeleteAccount: (id: string) => void;
  onAddCard: () => void;
  onEditCard: (card: CreditCard) => void;
  onDeleteCard: (id: string) => void;
  onPayCardInvoice: (cardId: string, accountId: string) => void;
  onAddSubscription: () => void;
  onEditSubscription: (sub: Subscription) => void;
  onToggleSubscription: (subId: string) => void;
  onDeleteSubscription: (subId: string) => void;
}

const KIND_LABELS: Record<Account['kind'], string> = {
  checking: 'Conta Corrente',
  savings: 'Poupança / Reserva',
  investment: 'Investimentos',
  wallet: 'Carteira',
};

export const AccountsAndCardsView: React.FC<AccountsAndCardsViewProps> = ({
  state,
  onAddAccount,
  onEditAccount,
  onDeleteAccount,
  onAddCard,
  onEditCard,
  onDeleteCard,
  onPayCardInvoice,
  onAddSubscription,
  onEditSubscription,
  onToggleSubscription,
  onDeleteSubscription,
}) => {
  const [payingCardId, setPayingCardId] = useState<string | null>(null);
  const [payAccountId, setPayAccountId] = useState<string>('');

  const totalAccountsCents = state.accounts.reduce(
    (sum, a) => sum + getAccountBalanceCents(a, state.transactions),
    0
  );

  const activeSubsMonthly = state.subscriptions
    .filter((s) => s.status === 'active')
    .reduce((sum, s) => {
      return (
        sum +
        (s.billingCycle === 'yearly'
          ? Math.round(s.amountCents / 12)
          : s.amountCents)
      );
    }, 0);

  return (
    <div className="space-y-8">
      {/* Bank Accounts Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Contas e Carteiras
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total consolidado:{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                {formatBRL(totalAccountsCents)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onAddAccount}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova conta</span>
          </button>
        </div>

        {state.accounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D111A] p-8 text-center">
            <Landmark className="h-6 w-6 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma conta cadastrada
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Adicione suas contas correntes, carteiras ou reservas para acompanhar seu saldo real.
            </p>
            <button
              type="button"
              onClick={onAddAccount}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Criar primeira conta</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {state.accounts.map((acc) => {
              const balanceCents = getAccountBalanceCents(acc, state.transactions);
              return (
                <div
                  key={acc.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                        {acc.institution} · {KIND_LABELS[acc.kind]}
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {acc.name}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditAccount(acc)}
                        aria-label={`Editar ${acc.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAccount(acc.id)}
                        aria-label={`Excluir ${acc.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <p
                      className={`font-mono tabular-nums text-xl font-semibold ${
                        balanceCents >= 0
                          ? 'text-slate-900 dark:text-white'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatBRL(balanceCents)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                      {acc.yieldLabel
                        ? acc.yieldLabel
                        : `Saldo inicial: ${formatBRL(acc.initialBalanceCents)}`}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Credit Cards Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Cartões de Crédito e Faturas
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Faturas calculadas automaticamente a partir das compras no cartão
            </p>
          </div>
          <button
            type="button"
            onClick={onAddCard}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Novo cartão</span>
          </button>
        </div>

        {state.cards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D111A] p-8 text-center">
            <CardIcon className="h-6 w-6 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhum cartão de crédito cadastrado
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Adicione seus cartões para controlar limite disponível, fechamento e pagamento de faturas.
            </p>
            <button
              type="button"
              onClick={onAddCard}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar cartão</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {state.cards.map((card) => {
              const openInvoiceCents = getCardOpenInvoiceCents(card, state.transactions);
              const utilization = Math.min(
                100,
                Math.round((openInvoiceCents / Math.max(1, card.limitCents)) * 100)
              );
              const availableCents = Math.max(0, card.limitCents - openInvoiceCents);

              return (
                <div
                  key={card.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 space-y-5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {card.issuer} · {card.network} · Final {card.lastFour}
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-semibold text-slate-900 dark:text-white">
                        {card.name}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditCard(card)}
                        aria-label={`Editar cartão ${card.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCard(card.id)}
                        aria-label={`Excluir cartão ${card.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        Fatura em Aberto
                      </span>
                      <span className="mt-1 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-white block">
                        {formatBRL(openInvoiceCents)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-500 dark:text-slate-400 block">
                        Limite Disponível
                      </span>
                      <span className="mt-1 font-mono tabular-nums text-base font-medium text-emerald-600 dark:text-emerald-400 block">
                        {formatBRL(availableCents)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1.5">
                      <span>Uso do limite ({utilization}%)</span>
                      <span className="font-mono tabular-nums">
                        Limite: {formatBRL(card.limitCents)}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          utilization > 75 ? 'bg-amber-500' : 'bg-violet-500'
                        }`}
                        style={{ width: `${utilization}%` }}
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Fecha dia {card.closingDay} · Vence dia {card.dueDay}
                    </span>

                    {payingCardId === card.id ? (
                      <div className="flex items-center gap-2">
                        <select
                          value={payAccountId || state.accounts[0]?.id || ''}
                          onChange={(e) => setPayAccountId(e.target.value)}
                          aria-label="Selecionar conta pagadora"
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
                        >
                          {state.accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.institution} · {a.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const accId = payAccountId || state.accounts[0]?.id;
                            if (accId) {
                              onPayCardInvoice(card.id, accId);
                            }
                            setPayingCardId(null);
                          }}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                        >
                          Confirmar
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayingCardId(null)}
                          className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={openInvoiceCents === 0 || state.accounts.length === 0}
                        onClick={() => {
                          setPayAccountId(state.accounts[0]?.id ?? '');
                          setPayingCardId(card.id);
                        }}
                        className="rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {openInvoiceCents === 0
                          ? 'Sem fatura aberta'
                          : state.accounts.length === 0
                          ? 'Crie uma conta para pagar'
                          : 'Pagar fatura'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Subscriptions Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] overflow-hidden">
        <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Assinaturas e Recorrências
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Custo mensal ativo:{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                {formatBRL(activeSubsMonthly)}/mês
              </span>{' '}
              ({formatBRL(activeSubsMonthly * 12)}/ano)
            </p>
          </div>
          <button
            type="button"
            onClick={onAddSubscription}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova assinatura</span>
          </button>
        </div>

        {state.subscriptions.length === 0 ? (
          <div className="py-10 px-6 text-center">
            <RefreshCw className="h-5 w-5 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma assinatura cadastrada
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Cadastre seus serviços mensais ou anuais para enxergar o impacto no seu orçamento.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {state.subscriptions.map((sub) => {
              const card = sub.cardId
                ? state.cards.find((c) => c.id === sub.cardId)
                : undefined;
              const acc = sub.accountId
                ? state.accounts.find((a) => a.id === sub.accountId)
                : undefined;
              const isActive = sub.status === 'active';

              return (
                <div
                  key={sub.id}
                  className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium ${
                        isActive
                          ? 'text-slate-900 dark:text-slate-100'
                          : 'text-slate-400 line-through'
                      }`}
                    >
                      {sub.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {sub.category} ·{' '}
                      {card
                        ? `${card.issuer} ${card.name}`
                        : acc
                        ? `${acc.institution} ${acc.name}`
                        : 'Sem vínculo'}{' '}
                      · Próxima: {formatFullDateBR(sub.nextBillingDate)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-medium text-slate-900 dark:text-slate-100">
                      {formatBRL(sub.amountCents)}/
                      {sub.billingCycle === 'yearly' ? 'ano' : 'mês'}
                    </span>

                    <button
                      type="button"
                      onClick={() => onToggleSubscription(sub.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-500/50'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      {isActive ? 'Pausar' : 'Reativar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onEditSubscription(sub)}
                      aria-label={`Editar ${sub.name}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSubscription(sub.id)}
                      aria-label={`Excluir ${sub.name}`}
                      className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
