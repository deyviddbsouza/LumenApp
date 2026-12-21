import { Button, IconButton } from '../ui/Button';
import {
  DiscardChangesDialog,
  UnsavedIndicator,
  useDiscardGuard,
} from '../ui/UnsavedChanges';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { saveErrorMessage } from '../../utils/connection';
import { ModalPortal } from '../ModalPortal';
import { categoryColorStyle, categoryIcon } from '../categoryIcons';
import {
  getAccountBalanceCents,
  getCardInvoiceSummary,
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
import { getReconciledBalanceCents } from '../../utils/balanceAdjustment';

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
  /** Atalho do aviso de fatura: abre o pagamento deste cartão. */
  payCardRequest?: { cardId: string; nonce: number } | null;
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

const sectionCard =
  'lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4';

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
  payCardRequest,
  onAddSubscription,
  onEditSubscription,
  onToggleSubscription,
  onDeleteSubscription,
}) => {
  const [payingCardId, setPayingCardId] = useState<string | null>(null);
  const [adjustingAccount, setAdjustingAccount] = useState<Account | null>(null);
  const [targetBalanceInput, setTargetBalanceInput] = useState('');
  // Valor com que o diálogo abriu (saldo atual pré-preenchido): só
  // é "não salvo" o que difere dele — abrir sem digitar está limpo.
  const [adjustInitialInput, setAdjustInitialInput] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [payAccountId, setPayAccountId] = useState<string>('');
  const [payingInvoice, setPayingInvoice] = useState(false);
  const closeAdjustDialog = useCallback(() => {
    // Não fecha durante o salvamento (erro ficaria invisível).
    setAdjustingAccount((prev) => (adjustSavingRef.current ? prev : null));
  }, []);
  const adjustSavingRef = useRef(false);
  // Valor digitado e não ajustado: fechar pede confirmação de
  // descarte (durante o salvamento nem a confirmação abre).
  const adjustDirty =
    Boolean(adjustingAccount) && targetBalanceInput !== adjustInitialInput;
  const adjustGuard = useDiscardGuard({
    active: Boolean(adjustingAccount),
    dirty: adjustDirty && !adjustSaving,
    onClose: closeAdjustDialog,
  });
  const adjustDialogRef = useModalA11y<HTMLDivElement>(
    Boolean(adjustingAccount),
    adjustGuard.requestClose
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

  // Atalho "Pagar fatura" do aviso: abre o fluxo do cartão certo e
  // rola até ele. Sem conta pagadora, só navega — o botão do cartão
  // já explica ("Crie uma conta para pagar").
  const handledPayNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!payCardRequest) return;
    if (handledPayNonceRef.current === payCardRequest.nonce) return;
    handledPayNonceRef.current = payCardRequest.nonce;
    const card = state.cards.find((c) => c.id === payCardRequest.cardId);
    if (!card) return;
    if (state.accounts.length > 0) {
      setPayAccountId(state.accounts[0]?.id ?? '');
      setPayingCardId(card.id);
    }
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    document
      .getElementById(`lumen-card-${card.id}`)
      ?.scrollIntoView?.({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
    // Só o pedido dispara; state entra para achar cartão/conta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payCardRequest]);

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      {/* Resumo: título útil, sem repetir o "Contas e Cartões" da
          TopBar nem o subtítulo que só repetia as linhas abaixo. */}
      <section className={sectionCard}>
        <h2 className="text-[15px] font-bold text-ink-secondary">Resumo</h2>
        <div>
          <p className="text-xs text-ink-muted">Saldo total</p>
          <p
            className={`mt-1 font-numbers text-3xl font-bold ${
              totalAccountsCents >= 0 ? 'text-ink' : 'text-expense-text'
            }`}
          >
            {mask(formatBRL(totalAccountsCents))}
          </p>
          <p
            className={`mt-1.5 text-xs font-medium ${
              totalInvoicesCents > 0 ? 'text-expense-text' : 'text-ink-muted'
            }`}
          >
            Faturas em aberto{' '}
            <span className="font-numbers font-semibold">
              {mask(formatBRL(-totalInvoicesCents))}
            </span>
          </p>
        </div>
      </section>

      {/* Contas */}
      <section className={sectionCard}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[15px] font-bold text-ink-secondary">Contas</h3>
          {/* No vazio, o CTA único fica no estado vazio abaixo;
              "+ Nova" no cabeçalho só quando já há contas. */}
          {state.accounts.length > 0 && (
            <Button type="button" onClick={onAddAccount} aria-label="Nova conta">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova</span>
            </Button>
          )}
        </div>

        {state.accounts.length === 0 ? (
          <div className="rounded-panel border border-dashed border-border p-card sm:p-card-md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text-strong">
                  <Landmark className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-strong break-words">
                    Nenhuma conta cadastrada
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted break-words">
                    Adicione contas, carteiras ou reservas para acompanhar seu saldo real.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={onAddAccount}
                className="shrink-0 self-start sm:self-center"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Criar primeira conta</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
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
                      className="h-11 w-11 shrink-0 rounded-full bg-accent-tint text-accent-text-strong flex items-center justify-center font-bold"
                      aria-hidden="true"
                    >
                      {initial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink break-words">
                        {acc.name}
                      </p>
                      <p className="text-xs text-ink-faint break-words">
                        {acc.institution} · {KIND_LABELS[acc.kind]}
                        {acc.yieldLabel ? ` · ${acc.yieldLabel}` : ''}
                      </p>
                      <p
                        className={`mt-1 font-numbers text-base sm:text-lg font-bold whitespace-nowrap ${
                          balanceCents >= 0 ? 'text-ink' : 'text-expense-text'
                        }`}
                      >
                        {mask(formatBRL(balanceCents))}
                      </p>
                      {!acc.yieldLabel && (
                        <p className="text-xs text-ink-muted">
                          Saldo inicial:{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(acc.initialBalanceCents))}
                          </span>
                        </p>
                      )}
                      {(() => {
                        const reconciledCents = getReconciledBalanceCents(
                          acc,
                          state.transactions
                        );
                        const hasReconciled = state.transactions.some(
                          (t) =>
                            t.reconciledAt &&
                            (t.accountId === acc.id ||
                              t.targetAccountId === acc.id)
                        );
                        if (!hasReconciled) return null;
                        return (
                          <p className="text-xs text-ink-muted">
                            Conferido com o extrato:{' '}
                            <span className="font-numbers font-semibold text-ink">
                              {mask(formatBRL(reconciledCents))}
                            </span>
                            {reconciledCents !== balanceCents && (
                              <>
                                {' '}· faltam conferir{' '}
                                <span className="font-numbers">
                                  {mask(
                                    formatBRL(
                                      Math.abs(balanceCents - reconciledCents)
                                    )
                                  )}
                                </span>
                              </>
                            )}
                          </p>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pl-14">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustingAccount(acc);
                        const initialInput =
                          formatCentsToInput(balanceCents);
                        setTargetBalanceInput(initialInput);
                        setAdjustInitialInput(initialInput);
                        setAdjustError(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted hover:bg-surface-strong-hover px-3 py-1.5 text-xs font-semibold text-ink-secondary cursor-pointer"
                    >
                      <Scale className="h-3 w-3" aria-hidden="true" />
                      Ajustar saldo
                    </button>
                    <IconButton shape="rounded"
                      type="button"
                      onClick={() => onEditAccount(acc)}
                      aria-label={`Editar ${acc.name}`}
                      className="text-ink-faint transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:text-ink-hover hover:bg-surface-muted-hover"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton shape="rounded"
                      type="button"
                      onClick={() => onDeleteAccount(acc.id)}
                      aria-label={`Excluir ${acc.name}`}
                      className="text-ink-faint transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:text-danger-text-hover hover:bg-danger-tint-hover"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </IconButton>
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
            <h3 className="text-[15px] font-bold text-ink-secondary">Cartões</h3>
            <p className="text-xs text-ink-muted">
              Faturas calculadas automaticamente a partir das compras no cartão
            </p>
          </div>
          {/* No vazio, o CTA único fica no estado vazio abaixo;
              "+ Novo" no cabeçalho só quando já há cartões. */}
          {state.cards.length > 0 && (
            <Button type="button" onClick={onAddCard} aria-label="Novo cartão">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Novo</span>
            </Button>
          )}
        </div>

        {state.cards.length === 0 ? (
          <div className="rounded-panel border border-dashed border-border p-card sm:p-card-md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text-strong">
                  <CardIcon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-strong break-words">
                    Nenhum cartão de crédito cadastrado
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted break-words">
                    Controle limite, fechamento e pagamento de faturas.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={onAddCard}
                className="shrink-0 self-start sm:self-center"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar cartão</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
            {state.cards.map((card) => {
              const invoice = getCardInvoiceSummary(card, state.transactions);
              const openInvoiceCents = invoice.openCents;
              const future = { totalCents: invoice.nextCents, count: invoice.nextCount };
              // Limite comprometido = soma de todos os ciclos em aberto.
              const committedCents = invoice.committedCents;
              const utilization = Math.min(
                100,
                Math.round((committedCents / Math.max(1, card.limitCents)) * 100)
              );
              const availableCents = Math.max(0, card.limitCents - committedCents);
              const isNearLimit = utilization >= 90;
              const isHighUse = !isNearLimit && utilization >= 75;

              return (
                <div key={card.id} id={`lumen-card-${card.id}`} className="group space-y-3 scroll-mt-24">
                  <div className="flex items-start gap-3">
                    <span className="h-11 w-11 shrink-0 rounded-full bg-accent-tint text-accent-text-strong flex items-center justify-center">
                      <CardIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-ink break-words">
                        {card.name}
                      </p>
                      <p className="text-xs text-ink-faint break-words">
                        {card.issuer} · {card.network} ·{' '}
                        <span className="font-numbers">•••• {card.lastFour}</span>
                      </p>
                      <p className="text-xs text-ink-faint">
                        Fecha dia <span className="font-numbers">{card.closingDay}</span>{' '}
                        · vence dia <span className="font-numbers">{card.dueDay}</span>
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1 shrink-0">
                      <IconButton shape="rounded"
                        type="button"
                        onClick={() => onEditCard(card)}
                        aria-label={`Editar cartão ${card.name}`}
                        className="text-ink-faint transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:text-ink-hover hover:bg-surface-muted-hover"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </IconButton>
                      <IconButton shape="rounded"
                        type="button"
                        onClick={() => onDeleteCard(card.id)}
                        aria-label={`Excluir cartão ${card.name}`}
                        className="text-ink-faint transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:text-danger-text-hover hover:bg-danger-tint-hover"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </IconButton>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-ink-muted">Fatura atual</p>
                    <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                      <span className="font-numbers text-2xl font-bold text-ink">
                        {mask(formatBRL(openInvoiceCents))}
                      </span>
                      <span className="text-xs text-ink-faint">
                        de{' '}
                        <span className="font-numbers font-semibold">
                          {mask(formatBRL(card.limitCents))}
                        </span>{' '}
                        de limite
                      </span>
                    </p>
                    {invoice.cycle && openInvoiceCents > 0 && (
                      <p className="mt-1 text-xs text-ink-muted">
                        Fecha em{' '}
                        <span className="font-numbers">
                          {formatFullDateBR(invoice.cycle.closingDate)}
                        </span>{' '}
                        · vence em{' '}
                        <span className="font-numbers font-semibold text-ink">
                          {formatFullDateBR(invoice.cycle.dueDate)}
                        </span>
                      </p>
                    )}
                  </div>

                  <div>
                    <div
                      className="h-3 w-full rounded-full bg-surface-strong overflow-hidden"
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
                            ? 'bg-danger'
                            : isHighUse
                              ? 'bg-accent-deep'
                              : 'bg-accent-strong'
                        }`}
                        style={{ width: `${utilization}%` }}
                      />
                    </div>
                    <p
                      className={`mt-1.5 text-xs font-medium ${
                        isNearLimit ? 'text-danger-text' : 'text-ink-muted'
                      }`}
                    >
                      Disponível{' '}
                      <span className="font-numbers font-semibold text-ink">
                        {mask(formatBRL(availableCents))}
                      </span>{' '}
                      · <span className="font-numbers">{utilization}%</span> do
                      limite usado
                    </p>
                    {future.totalCents > 0 && (
                      <p className="mt-1 text-xs text-ink-muted">
                        Próximas faturas{' '}
                        <span className="font-numbers font-semibold text-ink">
                          {mask(formatBRL(future.totalCents))}
                        </span>{' '}
                        em{' '}
                        <span className="font-numbers">{future.count}</span>{' '}
                        {future.count === 1 ? 'lançamento' : 'lançamentos'}
                      </p>
                    )}
                  </div>

                  {payingCardId === card.id ? (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <select
                        value={payAccountId || state.accounts[0]?.id || ''}
                        onChange={(e) => setPayAccountId(e.target.value)}
                        aria-label="Selecionar conta pagadora"
                        className="w-full sm:w-auto rounded-chip border border-border bg-surface-subtle px-2.5 py-2 text-xs text-ink"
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
                          className="rounded-full bg-success-strong hover:bg-success disabled:opacity-50 px-4 py-2 text-xs font-semibold text-on-solid cursor-pointer disabled:cursor-not-allowed"
                        >
                          {payingInvoice ? 'Pagando...' : 'Confirmar'}
                        </button>
                        <button
                          type="button"
                          disabled={payingInvoice}
                          onClick={() => setPayingCardId(null)}
                          className="rounded-full border border-border px-4 py-2 text-xs text-ink-muted hover:text-ink-hover cursor-pointer disabled:opacity-50"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Button variant="dark"
                      type="button"
                      disabled={openInvoiceCents === 0 || state.accounts.length === 0}
                      onClick={() => {
                        setPayAccountId(state.accounts[0]?.id ?? '');
                        setPayingCardId(card.id);
                      }}
                      
                    >
                      {openInvoiceCents === 0
                        ? 'Sem fatura aberta'
                        : state.accounts.length === 0
                        ? 'Crie uma conta para pagar'
                        : 'Pagar fatura'}
                    </Button>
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
            <h3 className="text-[15px] font-bold text-ink-secondary">
              Assinaturas
            </h3>
            <p className="text-xs text-ink-muted">
              Custo mensal ativo:{' '}
              <span className="font-numbers font-semibold text-ink">
                {mask(formatBRL(activeSubsMonthly))}
              </span>
              /mês (
              <span className="font-numbers">
                {mask(formatBRL(activeSubsMonthly * 12))}
              </span>
              /ano)
            </p>
          </div>
          {/* No vazio, o CTA único fica no estado vazio abaixo;
              "+ Nova" no cabeçalho só quando já há assinaturas. */}
          {state.subscriptions.length > 0 && (
            <Button
              type="button"
              onClick={onAddSubscription}
              aria-label="Nova assinatura"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova</span>
            </Button>
          )}
        </div>

        {state.subscriptions.length === 0 ? (
          <div className="rounded-panel border border-dashed border-border p-card sm:p-card-md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text-strong">
                  <RefreshCw className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-strong break-words">
                    Nenhuma assinatura cadastrada
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted break-words">
                    Cadastre serviços mensais ou anuais e veja o impacto no orçamento.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={onAddSubscription}
                className="shrink-0 self-start sm:self-center"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Adicionar assinatura</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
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
                    <span className="lumen-cat-icon h-11 w-11 shrink-0 rounded-full flex items-center justify-center" style={categoryColorStyle(sub.category)}>
                      <SubIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`font-semibold break-words ${
                          isActive ? 'text-ink' : 'text-ink-faint line-through'
                        }`}
                      >
                        {sub.name}
                      </p>
                      <p className="text-xs text-ink-faint break-words">
                        {sub.category} ·{' '}
                        {card
                          ? `${card.issuer} ${card.name}`
                          : acc
                          ? `${acc.institution} ${acc.name}`
                          : 'Sem vínculo'}{' '}
                        ·{' '}
                        {isActive
                          ? `Renova em ${formatFullDateBR(sub.nextBillingDate)}`
                          : 'Pausada · não gera lançamentos'}
                      </p>
                      <p className="mt-1 text-sm font-semibold text-ink whitespace-nowrap">
                        <span className="font-numbers">
                          {mask(formatBRL(sub.amountCents))}
                        </span>
                        <span className="text-xs text-ink-faint">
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
                          ? 'bg-surface-muted text-ink-muted hover:bg-surface-strong-hover'
                          : 'bg-success-strong hover:bg-success text-on-solid'
                      }`}
                    >
                      {isActive ? 'Pausar' : 'Reativar'}
                    </button>
                    <IconButton shape="rounded"
                      type="button"
                      onClick={() => onEditSubscription(sub)}
                      aria-label={`Editar ${sub.name}`}
                      className="text-ink-faint transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:text-ink-hover hover:bg-surface-muted-hover"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </IconButton>
                    <IconButton shape="rounded"
                      type="button"
                      onClick={() => onDeleteSubscription(sub.id)}
                      aria-label={`Excluir ${sub.name}`}
                      className="text-ink-faint transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:text-danger-text-hover hover:bg-danger-tint-hover"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </IconButton>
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
          className="lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-50 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Ajustar saldo de ${adjustingAccount.name}`}
          onClick={adjustGuard.requestClose}
        >
          <div
            ref={adjustDialogRef}
            className="w-full min-w-0 sm:max-w-sm lumen-modal-card rounded-card bg-card p-card-md shadow-raised overflow-y-auto overflow-x-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="lumen-modal-scroll">
            <h3 className="mt-4 text-[15px] font-bold text-ink-secondary">
              Ajustar saldo
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              {adjustingAccount.name} · saldo atual no Lumen:{' '}
              <span className="font-numbers font-semibold text-ink">
                {formatBRL(
                  getAccountBalanceCents(adjustingAccount, state.transactions)
                )}
              </span>
            </p>
            <p className="mt-2 text-xs text-ink-muted">
              Informe o saldo real que está no banco agora. O Lumen cria um
              lançamento datado “Ajuste de saldo” pela diferença — sem
              reescrever o saldo inicial nem o histórico. Dá para editar ou
              excluir esse lançamento depois.
            </p>
            <label className="mt-4 block text-xs font-semibold text-ink-secondary">
              Saldo real (R$)
              <input
                id="adjust-balance-input"
                enterKeyHint="done"
                value={targetBalanceInput}
                onChange={(e) => {
                  setTargetBalanceInput(e.target.value);
                  if (adjustError) setAdjustError(null);
                }}
                inputMode="decimal"
                placeholder="2.130,78"
                aria-invalid={adjustError ? true : undefined}
                aria-describedby={
                  adjustError ? 'adjust-balance-error' : undefined
                }
                className="mt-1.5 w-full rounded-chip border border-border px-3 py-2.5 text-sm font-numbers text-ink outline-none focus:border-accent-border"
              />
            </label>
            {adjustError && (
              <p id="adjust-balance-error" role="alert" className="mt-2 text-xs font-medium text-danger-text">{adjustError}</p>
            )}
            </div>
            <UnsavedIndicator
              show={adjustDirty}
              className="mt-3"
            />
            <div className="lumen-modal-footer flex gap-2">
              <Button variant="secondary"
                type="button"
                disabled={adjustSaving}
                onClick={adjustGuard.requestClose}
                className="flex-1 text-ink-secondary"
              >
                Cancelar
              </Button>
              <Button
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
                  } catch (err) {
                    setAdjustError(
                      saveErrorMessage(err, 'Não foi possível ajustar. Tente novamente.')
                    );
                  } finally {
                    setAdjustSaving(false);
                    adjustSavingRef.current = false;
                  }
                }}
                className="flex-1"
              >
                {adjustSaving ? 'Ajustando...' : 'Ajustar saldo'}
              </Button>
            </div>
          </div>
        </div>
        <DiscardChangesDialog
          open={adjustGuard.confirmOpen}
          onContinue={adjustGuard.continueEditing}
          onDiscard={adjustGuard.discardAndClose}
        />
        </ModalPortal>
      )}
    </div>
  );
};
