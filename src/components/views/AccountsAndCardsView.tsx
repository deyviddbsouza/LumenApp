import React, { useCallback, useState } from 'react';
import {
  CreditCard as CardIcon,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
} from 'lucide-react';
import { useModalA11y } from '../useModalA11y';
import {
  getAccountBalanceCents,
  getCardOpenInvoiceCents,
  type LumenState,
} from '../../data/lumenRepository';
import type { Account, CreditCard, Subscription } from '../../types/lumen';
import {
  formatBRL,
  formatCentsToInput,
  formatFullDateBR,
  parseBRLInputToCents,
} from '../../utils/formatters';

interface AccountsAndCardsViewProps {
  state: LumenState;
  privacyHidden: boolean;
  onAddAccount: () => void;
  onEditAccount: (acc: Account) => void;
  onDeleteAccount: (id: string) => void;
  onAdjustAccountBalance: (acc: Account, targetBalanceCents: number) => Promise<void>;
  onAddCard: () => void;
  onEditCard: (card: CreditCard) => void;
  onDeleteCard: (id: string) => void;
  onPayCardInvoice: (cardId: string, accountId: string) => Promise<void>;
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
  privacyHidden,
  onAddAccount,
  onEditAccount,
  onDeleteAccount,
  onAdjustAccountBalance,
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
  const [adjustingAccount, setAdjustingAccount] = useState<Account | null>(null);
  const [targetBalanceInput, setTargetBalanceInput] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [payingInvoice, setPayingInvoice] = useState(false);
  const closeAdjustDialog = useCallback(() => setAdjustingAccount(null), []);
  const adjustDialogRef = useModalA11y<HTMLDivElement>(
    Boolean(adjustingAccount),
    closeAdjustDialog
  );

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

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);

  return (
    <div className="lumen-stagger space-y-6 sm:space-y-8">
      {/* Bank Accounts Section */}
      <section className="space-y-3.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-[#334155]">
              Contas e Carteiras
            </h2>
            <p className="text-xs text-[#475569]">
              Total consolidado:{' '}
              <span className="font-numbers font-semibold text-[#0F172A]">
                {mask(formatBRL(totalAccountsCents))}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onAddAccount}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova conta</span>
          </button>
        </div>

        {state.accounts.length === 0 ? (
          <div className="lumen-card rounded-3xl border border-dashed border-[#E2E8F0] bg-white p-6 sm:p-8 text-center">
            <Landmark className="h-6 w-6 text-[#64748B] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhuma conta cadastrada
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Adicione suas contas correntes, carteiras ou reservas para acompanhar seu saldo real.
            </p>
            <button
              type="button"
              onClick={onAddAccount}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Criar primeira conta</span>
            </button>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
            {state.accounts.map((acc) => {
              const balanceCents = getAccountBalanceCents(acc, state.transactions);
              return (
                <div
                  key={acc.id}
                  className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-4 shadow-2xs hover:border-[#0F172A]/45 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#475569] truncate">
                        {acc.institution} · {KIND_LABELS[acc.kind]}
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-[#0F172A] truncate">
                        {acc.name}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditAccount(acc)}
                        aria-label={`Editar ${acc.name}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAccount(acc.id)}
                        aria-label={`Excluir ${acc.name}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#64748B] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <p
                      className={`font-numbers text-lg sm:text-xl font-bold truncate ${
                        balanceCents >= 0 ? 'text-[#0F172A]' : 'text-rose-700'
                      }`}
                    >
                      {mask(formatBRL(balanceCents))}
                    </p>
                    <p className="mt-1 text-xs text-[#475569] truncate">
                      {acc.yieldLabel ? (
                        acc.yieldLabel
                      ) : (
                        <>
                          Saldo inicial:{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(acc.initialBalanceCents))}
                          </span>
                        </>
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustingAccount(acc);
                        setTargetBalanceInput(formatCentsToInput(balanceCents));
                        setAdjustError(null);
                      }}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] px-2.5 py-1.5 text-[11px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
                    >
                      <Scale className="h-3 w-3" aria-hidden="true" />
                      Ajustar saldo
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Credit Cards Section */}
      <section className="space-y-3.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-[#334155]">
              Cartões de Crédito e Faturas
            </h2>
            <p className="text-xs text-[#475569]">
              Faturas calculadas automaticamente a partir das compras no cartão
            </p>
          </div>
          <button
            type="button"
            onClick={onAddCard}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Novo cartão</span>
          </button>
        </div>

        {state.cards.length === 0 ? (
          <div className="lumen-card rounded-3xl border border-dashed border-[#E2E8F0] bg-white p-6 sm:p-8 text-center">
            <CardIcon className="h-6 w-6 text-[#64748B] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhum cartão de crédito cadastrado
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Adicione seus cartões para controlar limite disponível, fechamento e pagamento de faturas.
            </p>
            <button
              type="button"
              onClick={onAddCard}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar cartão</span>
            </button>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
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
                  className="lumen-card rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden shadow-2xs"
                >
                  {/* Visual Banking Brown Card Face */}
                  <div className="bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#78350F] text-white p-4 sm:p-5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-[#FDE68A] truncate">
                        {card.issuer} · {card.network}
                      </p>
                      <h3 className="mt-0.5 font-display text-base sm:text-lg font-bold truncate">
                        {card.name}
                      </h3>
                      <p className="mt-2 font-mono text-xs tracking-widest text-[#FCD34D]">
                        •••• •••• •••• {card.lastFour}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditCard(card)}
                        aria-label={`Editar cartão ${card.name}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#FDE68A] hover:text-white hover:bg-white/15 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCard(card.id)}
                        aria-label={`Excluir cartão ${card.name}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#FDE68A] hover:text-rose-200 hover:bg-white/15 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
                    <div className="grid grid-cols-2 gap-3 sm:gap-4">
                      <div className="min-w-0">
                        <span className="text-xs text-[#475569] block">
                          Fatura em Aberto
                        </span>
                        <span className="mt-1 font-numbers text-lg sm:text-2xl font-bold text-[#0F172A] block truncate">
                          {mask(formatBRL(openInvoiceCents))}
                        </span>
                      </div>
                      <div className="min-w-0 text-right">
                        <span className="text-xs text-[#475569] block">
                          Limite Disponível
                        </span>
                        <span className="mt-1 font-numbers text-sm sm:text-base font-semibold text-emerald-700 block truncate">
                          {mask(formatBRL(availableCents))}
                        </span>
                      </div>
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] mb-1.5">
                        <span>Uso do limite (<span className="font-numbers">{utilization}%</span>)</span>
                        <span>
                          Limite:{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(card.limitCents))}
                          </span>
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                        <div
                          className={`lumen-progress-bar h-full rounded-full ${
                            utilization > 75 ? 'bg-amber-600' : 'bg-[#0F172A]'
                          }`}
                          style={{ width: `${utilization}%` }}
                        />
                      </div>
                    </div>

                    <div className="pt-4 border-t border-[#F1F5F9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <span className="text-xs text-[#475569]">
                        Fecha dia <span className="font-numbers">{card.closingDay}</span> · Vence dia <span className="font-numbers">{card.dueDay}</span>
                      </span>

                      {payingCardId === card.id ? (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                          <select
                            value={payAccountId || state.accounts[0]?.id || ''}
                            onChange={(e) => setPayAccountId(e.target.value)}
                            aria-label="Selecionar conta pagadora"
                            className="w-full sm:w-auto rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs text-[#0F172A]"
                          >
                            {state.accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.institution} · {a.name}
                              </option>
                            ))}
                          </select>
                          <div className="grid grid-cols-2 sm:flex items-center gap-2">
                            <button
                              type="button"
                              disabled={payingInvoice}
                              onClick={async () => {
                                const accId = payAccountId || state.accounts[0]?.id;
                                if (!accId || payingInvoice) return;
                                setPayingInvoice(true);
                                try {
                                  await onPayCardInvoice(card.id, accId);
                                  setPayingCardId(null);
                                } finally {
                                  setPayingInvoice(false);
                                }
                              }}
                              className="rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white cursor-pointer disabled:cursor-not-allowed"
                            >
                              {payingInvoice ? 'Pagando...' : 'Confirmar'}
                            </button>
                            <button
                              type="button"
                              disabled={payingInvoice}
                              onClick={() => setPayingCardId(null)}
                              className="rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer disabled:opacity-50"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={openInvoiceCents === 0 || state.accounts.length === 0}
                          onClick={() => {
                            setPayAccountId(state.accounts[0]?.id ?? '');
                            setPayingCardId(card.id);
                          }}
                          className="w-full sm:w-auto min-h-[38px] rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-40 px-4 py-2 text-xs font-bold text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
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
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Subscriptions Section */}
      <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 overflow-hidden shadow-2xs">
        <div className="p-4 sm:p-6 border-b border-[#F1F5F9] flex flex-wrap items-center justify-between gap-3 sm:gap-4">
          <div>
            <h2 className="text-[15px] font-bold text-[#334155]">
              Assinaturas e Recorrências
            </h2>
            <p className="text-xs text-[#475569]">
              Custo mensal ativo:{' '}
              <span className="font-numbers font-semibold text-[#0F172A]">
                {mask(formatBRL(activeSubsMonthly))}
              </span>
              /mês (
              <span className="font-numbers">
                {mask(formatBRL(activeSubsMonthly * 12))}
              </span>
              /ano)
            </p>
          </div>
          <button
            type="button"
            onClick={onAddSubscription}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] px-3.5 py-2 text-xs font-semibold text-[#1E293B] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
            <span>Nova assinatura</span>
          </button>
        </div>

        {state.subscriptions.length === 0 ? (
          <div className="py-10 px-6 text-center">
            <RefreshCw className="h-5 w-5 text-[#64748B] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhuma assinatura cadastrada
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Cadastre seus serviços mensais ou anuais para enxergar o impacto no seu orçamento.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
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
                  className="px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 hover:bg-[#F8FAFC] transition-colors"
                >
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isActive ? 'text-[#0F172A]' : 'text-[#64748B] line-through'
                      }`}
                    >
                      {sub.name}
                    </p>
                    <p className="text-xs text-[#475569] truncate">
                      {sub.category} ·{' '}
                      {card
                        ? `${card.issuer} ${card.name}`
                        : acc
                        ? `${acc.institution} ${acc.name}`
                        : 'Sem vínculo'}{' '}
                      · Próxima: {formatFullDateBR(sub.nextBillingDate)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3 shrink-0">
                    <span className="text-sm font-semibold text-[#0F172A]">
                      <span className="font-numbers">
                        {mask(formatBRL(sub.amountCents))}
                      </span>
                      /{sub.billingCycle === 'yearly' ? 'ano' : 'mês'}
                    </span>

                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleSubscription(sub.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          isActive
                            ? 'border border-[#E2E8F0] text-[#475569] hover:border-amber-600/50'
                            : 'bg-emerald-700 hover:bg-emerald-600 text-white'
                        }`}
                      >
                        {isActive ? 'Pausar' : 'Reativar'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onEditSubscription(sub)}
                        aria-label={`Editar ${sub.name}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSubscription(sub.id)}
                        aria-label={`Excluir ${sub.name}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#64748B] hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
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

      {adjustingAccount && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Ajustar saldo de ${adjustingAccount.name}`}
          onClick={() => setAdjustingAccount(null)}
        >
          <div
            ref={adjustDialogRef}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[15px] font-bold text-[#334155]">
              Ajustar saldo
            </h3>
            <p className="mt-1 text-xs text-[#475569]">
              {adjustingAccount.name} · saldo atual no Lumen:{' '}
              <span className="font-numbers font-semibold text-[#0F172A]">
                {formatBRL(
                  getAccountBalanceCents(adjustingAccount, state.transactions)
                )}
              </span>
            </p>
            <p className="mt-2 text-xs text-[#475569]">
              Informe o saldo real que está no banco agora. O Lumen corrige a
              diferença sem apagar nenhum lançamento.
            </p>
            <label className="mt-4 block text-xs font-semibold text-[#334155]">
              Saldo real (R$)
              <input
                value={targetBalanceInput}
                onChange={(e) => setTargetBalanceInput(e.target.value)}
                inputMode="decimal"
                placeholder="2.130,78"
                className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm font-numbers text-[#0F172A] outline-none focus:border-amber-400"
              />
            </label>
            {adjustError && (
              <p className="mt-2 text-xs font-medium text-rose-700">{adjustError}</p>
            )}
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setAdjustingAccount(null)}
                className="flex-1 rounded-lg border border-[#E2E8F0] px-4 py-2.5 text-xs font-semibold text-[#334155] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={adjustSaving}
                onClick={async () => {
                  const target = parseBRLInputToCents(targetBalanceInput);
                  if (target === null) {
                    setAdjustError('Informe um valor válido, ex.: 2.130,78.');
                    return;
                  }
                  setAdjustSaving(true);
                  try {
                    await onAdjustAccountBalance(adjustingAccount, target);
                    setAdjustingAccount(null);
                  } catch {
                    setAdjustError('Não foi possível ajustar. Tente novamente.');
                  } finally {
                    setAdjustSaving(false);
                  }
                }}
                className="flex-1 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
              >
                {adjustSaving ? 'Ajustando...' : 'Ajustar saldo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
