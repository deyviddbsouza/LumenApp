import React, { useCallback, useRef, useState } from 'react';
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
import { ModalPortal } from '../ModalPortal';
import { categoryIcon } from '../categoryIcons';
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

const actionBtn =
  'min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md text-[#64748B] cursor-pointer transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100';

const addBtn =
  'min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap';

const sectionCard =
  'lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4';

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
  const closeAdjustDialog = useCallback(() => {
    // Não fecha durante o salvamento (erro ficaria invisível).
    setAdjustingAccount((prev) => (adjustSavingRef.current ? prev : null));
  }, []);
  const adjustSavingRef = useRef(false);
  const adjustDialogRef = useModalA11y<HTMLDivElement>(
    Boolean(adjustingAccount),
    closeAdjustDialog
  );

  const totalAccountsCents = state.accounts.reduce(
    (sum, a) => sum + getAccountBalanceCents(a, state.transactions),
    0
  );

  const totalInvoicesCents = state.cards.reduce(
    (sum, c) => sum + getCardOpenInvoiceCents(c, state.transactions),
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
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      {/* Resumo */}
      <section className={sectionCard}>
        <div>
          <h2 className="text-lg font-bold text-[#0F172A]">
            Contas e Cartões
          </h2>
          <p className="text-xs text-[#475569]">
            Saldo das contas e faturas em aberto em um só lugar
          </p>
        </div>
        <div>
          <p className="text-xs text-[#475569]">Saldo total</p>
          <p
            className={`mt-1 font-numbers text-3xl font-bold ${
              totalAccountsCents >= 0 ? 'text-[#0F172A]' : 'text-rose-700'
            }`}
          >
            {mask(formatBRL(totalAccountsCents))}
          </p>
          <p
            className={`mt-1.5 text-xs font-medium ${
              totalInvoicesCents > 0 ? 'text-rose-700' : 'text-[#475569]'
            }`}
          >
            Faturas em aberto{' '}
            <span className="font-numbers font-semibold">
              {mask(formatBRL(totalInvoicesCents))}
            </span>
          </p>
        </div>
      </section>

      {/* Contas */}
      <section className={sectionCard}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[15px] font-bold text-[#334155]">Contas</h3>
          <button type="button" onClick={onAddAccount} className={addBtn}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova</span>
          </button>
        </div>

        {state.accounts.length === 0 ? (
          <div className="py-6 text-center">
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
          <div className="lumen-stagger grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5">
            {state.accounts.map((acc) => {
              const balanceCents = getAccountBalanceCents(acc, state.transactions);
              const initial = (acc.institution || acc.name)
                .trim()
                .charAt(0)
                .toUpperCase();
              return (
                <div key={acc.id} className="group space-y-2.5">
                  <div className="flex items-center gap-3">
                    <span
                      className="h-11 w-11 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center font-bold"
                      aria-hidden="true"
                    >
                      {initial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#0F172A] break-words">
                        {acc.name}
                      </p>
                      <p className="text-xs text-[#64748B] break-words">
                        {acc.institution} · {KIND_LABELS[acc.kind]}
                        {acc.yieldLabel ? ` · ${acc.yieldLabel}` : ''}
                      </p>
                      <p
                        className={`mt-1 font-numbers text-base sm:text-lg font-bold whitespace-nowrap ${
                          balanceCents >= 0 ? 'text-[#0F172A]' : 'text-rose-700'
                        }`}
                      >
                        {mask(formatBRL(balanceCents))}
                      </p>
                      {!acc.yieldLabel && (
                        <p className="text-xs text-[#475569]">
                          Saldo inicial:{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(acc.initialBalanceCents))}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pl-14">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustingAccount(acc);
                        setTargetBalanceInput(formatCentsToInput(balanceCents));
                        setAdjustError(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#334155] cursor-pointer"
                    >
                      <Scale className="h-3 w-3" aria-hidden="true" />
                      Ajustar saldo
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditAccount(acc)}
                      aria-label={`Editar ${acc.name}`}
                      className={`${actionBtn} hover:text-[#0F172A] hover:bg-[#F1F5F9]`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAccount(acc.id)}
                      aria-label={`Excluir ${acc.name}`}
                      className={`${actionBtn} hover:text-rose-700 hover:bg-rose-50`}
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

      {/* Cartões */}
      <section className={sectionCard}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-[#334155]">Cartões</h3>
            <p className="text-xs text-[#475569]">
              Faturas calculadas automaticamente a partir das compras no cartão
            </p>
          </div>
          <button type="button" onClick={onAddCard} className={addBtn}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Novo</span>
          </button>
        </div>

        {state.cards.length === 0 ? (
          <div className="py-6 text-center">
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
          <div className="lumen-stagger grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-6">
            {state.cards.map((card) => {
              const openInvoiceCents = getCardOpenInvoiceCents(card, state.transactions);
              const utilization = Math.min(
                100,
                Math.round((openInvoiceCents / Math.max(1, card.limitCents)) * 100)
              );
              const availableCents = Math.max(0, card.limitCents - openInvoiceCents);
              const isNearLimit = utilization >= 90;
              const isHighUse = !isNearLimit && utilization >= 75;

              return (
                <div key={card.id} className="group space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="h-11 w-11 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                      <CardIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#0F172A] break-words">
                        {card.name}
                      </p>
                      <p className="text-xs text-[#64748B] break-words">
                        {card.issuer} · {card.network} ·{' '}
                        <span className="font-numbers">•••• {card.lastFour}</span>
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Fecha dia <span className="font-numbers">{card.closingDay}</span>{' '}
                        · vence dia <span className="font-numbers">{card.dueDay}</span>
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditCard(card)}
                        aria-label={`Editar cartão ${card.name}`}
                        className={`${actionBtn} hover:text-[#0F172A] hover:bg-[#F1F5F9]`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCard(card.id)}
                        aria-label={`Excluir cartão ${card.name}`}
                        className={`${actionBtn} hover:text-rose-700 hover:bg-rose-50`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-[#475569]">Fatura atual</p>
                    <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                      <span className="font-numbers text-2xl font-bold text-[#0F172A]">
                        {mask(formatBRL(openInvoiceCents))}
                      </span>
                      <span className="text-xs text-[#64748B]">
                        de{' '}
                        <span className="font-numbers font-semibold">
                          {mask(formatBRL(card.limitCents))}
                        </span>{' '}
                        de limite
                      </span>
                    </p>
                  </div>

                  <div>
                    <div
                      className="h-3 w-full rounded-full bg-[#E2E8F0] overflow-hidden"
                      role="progressbar"
                      aria-label={`Uso do limite do cartão ${card.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={utilization}
                      aria-valuetext={`${utilization}% do limite usado`}
                    >
                      <div
                        className={`lumen-progress-bar h-full rounded-full ${
                          isNearLimit
                            ? 'bg-rose-600'
                            : isHighUse
                              ? 'bg-amber-600'
                              : 'bg-amber-500'
                        }`}
                        style={{ width: `${utilization}%` }}
                      />
                    </div>
                    <p
                      className={`mt-1.5 text-xs font-medium ${
                        isNearLimit ? 'text-rose-700' : 'text-[#475569]'
                      }`}
                    >
                      Disponível{' '}
                      <span className="font-numbers font-semibold text-emerald-700">
                        {mask(formatBRL(availableCents))}
                      </span>{' '}
                      · <span className="font-numbers">{utilization}%</span> do
                      limite usado
                    </p>
                  </div>

                  {payingCardId === card.id ? (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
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
                          className="rounded-full bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:cursor-not-allowed"
                        >
                          {payingInvoice ? 'Pagando...' : 'Confirmar'}
                        </button>
                        <button
                          type="button"
                          disabled={payingInvoice}
                          onClick={() => setPayingCardId(null)}
                          className="rounded-full border border-[#E2E8F0] px-4 py-2 text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer disabled:opacity-50"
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
                      className="min-h-[40px] rounded-full bg-slate-950 hover:bg-slate-800 disabled:opacity-40 px-4 py-2 text-xs font-bold text-white transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                    >
                      {openInvoiceCents === 0
                        ? 'Sem fatura aberta'
                        : state.accounts.length === 0
                        ? 'Crie uma conta para pagar'
                        : 'Pagar fatura'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Assinaturas */}
      <section className={sectionCard}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-[#334155]">
              Assinaturas
            </h3>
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
          <button type="button" onClick={onAddSubscription} className={addBtn}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova</span>
          </button>
        </div>

        {state.subscriptions.length === 0 ? (
          <div className="py-6 text-center">
            <RefreshCw className="h-5 w-5 text-[#64748B] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhuma assinatura cadastrada
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Cadastre seus serviços mensais ou anuais para enxergar o impacto no seu orçamento.
            </p>
            <button
              type="button"
              onClick={onAddSubscription}
              className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Adicionar assinatura
            </button>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5">
            {state.subscriptions.map((sub) => {
              const card = sub.cardId
                ? state.cards.find((c) => c.id === sub.cardId)
                : undefined;
              const acc = sub.accountId
                ? state.accounts.find((a) => a.id === sub.accountId)
                : undefined;
              const isActive = sub.status === 'active';
              const SubIcon = categoryIcon(sub.category, state.categories);

              return (
                <div key={sub.id} className="group space-y-2.5">
                  <div className="flex items-center gap-3">
                    <span className="h-11 w-11 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                      <SubIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`font-semibold break-words ${
                          isActive ? 'text-[#0F172A]' : 'text-[#64748B] line-through'
                        }`}
                      >
                        {sub.name}
                      </p>
                      <p className="text-xs text-[#64748B] break-words">
                        {sub.category} ·{' '}
                        {card
                          ? `${card.issuer} ${card.name}`
                          : acc
                          ? `${acc.institution} ${acc.name}`
                          : 'Sem vínculo'}{' '}
                        · Renova em {formatFullDateBR(sub.nextBillingDate)}
                      </p>
                      <p className="mt-1 text-sm font-semibold text-[#0F172A] whitespace-nowrap">
                        <span className="font-numbers">
                          {mask(formatBRL(sub.amountCents))}
                        </span>
                        <span className="text-xs text-[#64748B]">
                          /{sub.billingCycle === 'yearly' ? 'ano' : 'mês'}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pl-14">
                    <button
                      type="button"
                      onClick={() => onToggleSubscription(sub.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]'
                          : 'bg-emerald-700 hover:bg-emerald-600 text-white'
                      }`}
                    >
                      {isActive ? 'Pausar' : 'Reativar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditSubscription(sub)}
                      aria-label={`Editar ${sub.name}`}
                      className={`${actionBtn} hover:text-[#0F172A] hover:bg-[#F1F5F9]`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSubscription(sub.id)}
                      aria-label={`Excluir ${sub.name}`}
                      className={`${actionBtn} hover:text-rose-700 hover:bg-rose-50`}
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

      {adjustingAccount && (
        <ModalPortal>
        <div
          className="lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Ajustar saldo de ${adjustingAccount.name}`}
          onClick={closeAdjustDialog}
        >
          <div
            ref={adjustDialogRef}
            className="w-full min-w-0 sm:max-w-sm lumen-modal-card rounded-2xl bg-white p-5 shadow-xl overflow-y-auto overflow-x-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lumen-modal-scroll">
            <h3 className="mt-4 text-[15px] font-bold text-[#334155]">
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
                className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm font-numbers text-[#0F172A] outline-none focus:border-amber-700"
              />
            </label>
            {adjustError && (
              <p role="alert" className="mt-2 text-xs font-medium text-rose-700">{adjustError}</p>
            )}
            </div>
            <div className="lumen-modal-footer flex gap-2">
              <button
                type="button"
                disabled={adjustSaving}
                onClick={closeAdjustDialog}
                className="flex-1 min-h-[40px] rounded-lg border border-[#E2E8F0] px-4 py-2.5 text-xs font-semibold text-[#334155] cursor-pointer disabled:opacity-50"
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
                  adjustSavingRef.current = true;
                  try {
                    await onAdjustAccountBalance(adjustingAccount, target);
                    setAdjustingAccount(null);
                  } catch {
                    setAdjustError('Não foi possível ajustar. Tente novamente.');
                  } finally {
                    setAdjustSaving(false);
                    adjustSavingRef.current = false;
                  }
                }}
                className="flex-1 min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-60 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
              >
                {adjustSaving ? 'Ajustando...' : 'Ajustar saldo'}
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
};
