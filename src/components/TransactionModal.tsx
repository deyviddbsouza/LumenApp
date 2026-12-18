import { Button, IconButton } from './ui/Button';
import {
  DiscardChangesDialog,
  UnsavedIndicator,
  useDiscardGuard,
} from './ui/UnsavedChanges';
import React, { useEffect, useRef, useState } from 'react';
import { useModalA11y } from './useModalA11y';
import { ModalPortal } from './ModalPortal';
import { ChevronDown, X } from 'lucide-react';
import type {
  Account,
  CreditCard,
  CustomCategory,
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../types/lumen';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  formatCentsToInput,
  formatCurrencyInputLive,
  formatFullDateBR,
  formatTitleCaseBR,
  getTodayISO,
  parseBRLInputToCents,
} from '../utils/formatters';
import { categoryNamesForKind } from '../utils/categories';
import { categoryColorStyle, categoryIcon } from './categoryIcons';
import { CategoryPickerSheet } from './CategoryPickerSheet';
import type { InstallmentScope } from '../utils/installments';
import { cardInvoiceCycleForDate } from '../utils/cardInvoiceCycle';
import type { SaveTransactionInput } from '../data/apiClient';

interface TransactionModalProps {
  open: boolean;
  accounts: Account[];
  cards: CreditCard[];
  customCategories?: CustomCategory[];
  editingTransaction?: Transaction | null;
  /** Parcelas do grupo da linha editada (>1 mostra o escopo). */
  installmentGroupSize?: number;
  /** Partes atuais quando editando lançamento dividido. */
  splitParts?: Array<{ category: string; amountCents: number }>;
  defaultMode?: 'expense' | 'income' | 'card' | 'transfer';
  onClose: () => void;
  onSave: (tx: SaveTransactionInput, existingId?: string) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  accounts,
  cards,
  customCategories,
  editingTransaction,
  installmentGroupSize = 1,
  splitParts,
  defaultMode = 'expense',
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [mode, setMode] = useState<'expense' | 'income' | 'card' | 'transfer'>('expense');
  const [category, setCategory] = useState('Alimentação');
  const [accountId, setAccountId] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [cardId, setCardId] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [status, setStatus] = useState<TransactionStatus>('paid');
  const [isRecurring, setIsRecurring] = useState(false);
  const [installmentCurrent, setInstallmentCurrent] = useState('1');
  const [installmentTotal, setInstallmentTotal] = useState('');
  const [installmentScope, setInstallmentScope] =
    useState<InstallmentScope>('single');
  const [notes, setNotes] = useState('');
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitRows, setSplitRows] = useState<
    Array<{ category: string; amountInput: string }>
  >([]);
  const [error, setError] = useState('');
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);

  // Snapshot do formulário como abriu: fechar (X/Cancelar/Escape)
  // com qualquer campo diferente pede confirmação de descarte;
  // igual ao inicial fecha direto. Salvar chama onClose direto.
  const initialSnapshotRef = useRef<string | null>(null);
  const dirty =
    open &&
    initialSnapshotRef.current !== null &&
    initialSnapshotRef.current !==
      JSON.stringify([
        mode,
        title,
        amountInput,
        category,
        accountId,
        targetAccountId,
        cardId,
        date,
        status,
        isRecurring,
        installmentCurrent,
        installmentTotal,
        notes,
        installmentScope,
        splitEnabled,
        splitRows,
      ]);
  const guard = useDiscardGuard({ active: open, dirty, onClose });
  const dialogRef = useModalA11y<HTMLDivElement>(open, guard.requestClose);
  const submittedRef = useRef(false);
  useEffect(() => {
    if (open) submittedRef.current = false;
  }, [open]);
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCategorySheetOpen(false);
      initializedForRef.current = null;
      initialSnapshotRef.current = null;
      return;
    }
    // Initialize only when the modal opens (or switches to another item):
    // background syncs replace accounts/cards arrays every ~10s and must
    // not wipe what the user is typing.
    const initKey = editingTransaction
      ? `edit:${editingTransaction.id}`
      : `new:${defaultMode}`;
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;

    if (editingTransaction) {
      const nextMode: 'expense' | 'income' | 'card' | 'transfer' =
        editingTransaction.type === 'transfer'
          ? 'transfer'
          : editingTransaction.type === 'income'
          ? 'income'
          : editingTransaction.cardId
          ? 'card'
          : 'expense';

      const initial = {
        mode: nextMode,
        title: editingTransaction.title,
        amountInput: formatCentsToInput(
          splitParts && splitParts.length > 1
            ? splitParts.reduce((sum, part) => sum + part.amountCents, 0)
            : editingTransaction.amountCents
        ),
        category: editingTransaction.category,
        accountId: editingTransaction.accountId,
        targetAccountId:
          editingTransaction.targetAccountId ??
          accounts[1]?.id ??
          accounts[0]?.id ??
          '',
        cardId: editingTransaction.cardId ?? cards[0]?.id ?? '',
        date: editingTransaction.date,
        status: editingTransaction.status,
        isRecurring: Boolean(editingTransaction.isRecurring),
        installmentCurrent: String(editingTransaction.installmentCurrent ?? 1),
        installmentTotal: editingTransaction.installmentTotal
          ? String(editingTransaction.installmentTotal)
          : '',
        notes: editingTransaction.notes ?? '',
        installmentScope: 'single' as InstallmentScope,
        splitEnabled: Boolean(splitParts && splitParts.length > 1),
        splitRows: (splitParts ?? []).map((part) => ({
          category: part.category,
          amountInput: formatCentsToInput(part.amountCents),
        })),
      };
      setMode(initial.mode);
      setTitle(initial.title);
      setAmountInput(initial.amountInput);
      setCategory(initial.category);
      setAccountId(initial.accountId);
      setTargetAccountId(initial.targetAccountId);
      setCardId(initial.cardId);
      setDate(initial.date);
      setStatus(initial.status);
      setIsRecurring(initial.isRecurring);
      setInstallmentCurrent(initial.installmentCurrent);
      setInstallmentTotal(initial.installmentTotal);
      setNotes(initial.notes);
      setInstallmentScope(initial.installmentScope);
      setSplitEnabled(initial.splitEnabled);
      setSplitRows(initial.splitRows);
      initialSnapshotRef.current = JSON.stringify(Object.values(initial));
      setError('');
      return;
    }

    const initial = {
      mode: defaultMode,
      title: '',
      amountInput: '',
      category:
        defaultMode === 'income'
          ? (INCOME_CATEGORIES[0] ?? '')
          : defaultMode === 'transfer'
          ? 'Transferência'
          : (EXPENSE_CATEGORIES[0] ?? ''),
      accountId: accounts[0]?.id ?? '',
      targetAccountId: accounts[1]?.id ?? accounts[0]?.id ?? '',
      cardId: cards[0]?.id ?? '',
      date: getTodayISO(),
      status: (defaultMode === 'card' ? 'pending' : 'paid') as TransactionStatus,
      isRecurring: false,
      installmentCurrent: '1',
      installmentTotal: '',
      notes: '',
      installmentScope: 'single' as InstallmentScope,
      splitEnabled: false,
      splitRows: [] as Array<{ category: string; amountInput: string }>,
    };
    setMode(initial.mode);
    setTitle(initial.title);
    setAmountInput(initial.amountInput);
    setCategory(initial.category);
    setAccountId(initial.accountId);
    setTargetAccountId(initial.targetAccountId);
    setCardId(initial.cardId);
    setDate(initial.date);
    setStatus(initial.status);
    setIsRecurring(initial.isRecurring);
    setInstallmentCurrent(initial.installmentCurrent);
    setInstallmentTotal(initial.installmentTotal);
    setNotes(initial.notes);
    setSplitEnabled(initial.splitEnabled);
    setSplitRows(initial.splitRows);
    initialSnapshotRef.current = JSON.stringify(Object.values(initial));
    setError('');
  }, [open, editingTransaction, defaultMode, accounts, cards, splitParts]);

  if (!open) return null;

  const incomeCategoryNames = categoryNamesForKind(customCategories, 'income');
  const expenseCategoryNames = categoryNamesForKind(customCategories, 'expense');

  const handleModeSwitch = (next: 'expense' | 'income' | 'card' | 'transfer') => {
    setCategorySheetOpen(false);
    setMode(next);
    setError('');
    if (next === 'income') {
      if (!incomeCategoryNames.includes(category)) setCategory(INCOME_CATEGORIES[0] ?? '');
      setStatus('paid');
    } else if (next === 'transfer') {
      setCategory('Transferência');
      setStatus('paid');
    } else if (next === 'card') {
      if (!expenseCategoryNames.includes(category)) setCategory(EXPENSE_CATEGORIES[0] ?? '');
      if (!cardId && cards[0]) setCardId(cards[0].id);
      if (!editingTransaction) setStatus('pending');
    } else {
      if (!expenseCategoryNames.includes(category)) setCategory(EXPENSE_CATEGORIES[0] ?? '');
      if (!editingTransaction) setStatus('paid');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;
    const amountCents = parseBRLInputToCents(amountInput);

    if (!title.trim()) {
      setError('Informe uma descrição para o lançamento.');
      return;
    }
    if (!amountCents || amountCents <= 0) {
      setError('Informe um valor válido maior que zero.');
      return;
    }
    if (!date) {
      setError('Informe a data do lançamento.');
      return;
    }
    if (installmentTotal) {
      const total = Number(installmentTotal);
      const current = Number(installmentCurrent);
      if (
        !Number.isInteger(total) || total < 2 || total > 36 ||
        !Number.isInteger(current) || current < 1 || current > total
      ) {
        setError('Parcelas inválidas: total entre 2 e 36 e parcela atual até o total.');
        return;
      }
    }
    if (mode === 'card' && !cardId) {
      setError('Cadastre ou selecione um cartão de crédito primeiro.');
      return;
    }
    if (mode !== 'card' && !accountId) {
      setError('Cadastre ou selecione uma conta primeiro.');
      return;
    }
    if (mode === 'transfer' && (!targetAccountId || targetAccountId === accountId)) {
      setError('Selecione uma conta de destino diferente da conta de origem.');
      return;
    }

    const type: TransactionType =
      mode === 'income' ? 'income' : mode === 'transfer' ? 'transfer' : 'expense';

    let splits: Array<{ category: string; amountCents: number }> | undefined;
    if (splitEnabled && mode !== 'transfer') {
      if (installmentTotal) {
        setError('Compra parcelada não pode ser dividida em categorias.');
        return;
      }
      if (isRecurring) {
        setError('Lançamento recorrente não pode ser dividido em categorias.');
        return;
      }
      splits = splitRows.map((row) => ({
        category: row.category,
        amountCents: parseBRLInputToCents(row.amountInput) ?? 0,
      }));
      if (splits.length < 2 || splits.some((part) => part.amountCents <= 0)) {
        setError('Divida em pelo menos 2 partes com valor maior que zero.');
        return;
      }
      const partsSum = splits.reduce((sum, part) => sum + part.amountCents, 0);
      if (partsSum !== amountCents) {
        setError(
          `A soma das partes (${formatCentsToInput(partsSum)}) precisa ser igual ao valor total (${formatCentsToInput(amountCents)}).`
        );
        return;
      }
      if (new Set(splits.map((part) => part.category)).size !== splits.length) {
        setError('Use cada categoria uma vez só na divisão.');
        return;
      }
    }

    const parsedTotal = installmentTotal ? Number(installmentTotal) : undefined;
    const parsedCurrent = parsedTotal ? Math.max(1, Number(installmentCurrent) || 1) : undefined;

    submittedRef.current = true;
    onSave(
      {
        title: title.trim(),
        amountCents,
        type,
        category: mode === 'transfer' ? 'Transferência' : category,
        // Cartão não ganha a primeira conta emprestada.
        accountId: mode === 'card' ? '' : accountId,
        targetAccountId: mode === 'transfer' ? targetAccountId : undefined,
        cardId: mode === 'card' ? cardId : undefined,
        date,
        status,
        isRecurring,
        installmentCurrent: parsedCurrent,
        installmentTotal: parsedTotal,
        // No modal o valor é o de CADA parcela.
        installmentAmountMode: parsedTotal ? 'installment' : undefined,
        installmentScope:
          editingTransaction?.installmentGroupId && installmentGroupSize > 1
            ? installmentScope
            : undefined,
        notes: notes.trim() || undefined,
        splits,
      },
      editingTransaction?.id
    );

    onClose();
  };

  const baseCategories =
    mode === 'income' ? incomeCategoryNames : expenseCategoryNames;
  // Lançamento antigo pode ter categoria fora da lista atual: mantém a
  // opção visível para não trocar o valor sem o usuário perceber.
  const categories =
    mode !== 'transfer' && category && !baseCategories.includes(category)
      ? [...baseCategories, category]
      : baseCategories;

  const SelectedCategoryIcon = categoryIcon(category, customCategories);

  return (
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-tx-title"
    >
      <div ref={dialogRef} className="w-full min-w-0 max-w-lg animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden">
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 28 28" className="h-8 w-8 shrink-0 text-accent-text-bright" fill="none" aria-hidden="true">
              <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="47 16" transform="rotate(-25 14 14)" />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
          <h2
            id="modal-tx-title"
            className="font-display text-base sm:text-lg font-bold text-ink"
          >
            {editingTransaction ? 'Editar Lançamento' : 'Novo Lançamento'}
          </h2>
          </div>
          <IconButton
            type="button"
            onClick={guard.requestClose}
            aria-label="Fechar"
            className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <form onSubmit={handleSubmit} className="lumen-modal-form min-w-0">
          <div className="lumen-modal-scroll space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-full bg-surface-muted [&>*]:min-w-0">
            <button
              type="button"
              aria-pressed={mode === 'expense'}
              onClick={() => handleModeSwitch('expense')}
              className={`min-w-0 min-h-[44px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
                mode === 'expense'
                  ? 'bg-danger text-on-solid shadow-sm'
                  : 'text-ink-muted hover:text-ink-hover'
              }`}
            >
              Despesa
            </button>
            <button
              type="button"
              aria-pressed={mode === 'income'}
              onClick={() => handleModeSwitch('income')}
              className={`min-w-0 min-h-[44px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
                mode === 'income'
                  ? 'bg-success text-on-solid shadow-sm'
                  : 'text-ink-muted hover:text-ink-hover'
              }`}
            >
              Receita
            </button>
            <button
              type="button"
              aria-pressed={mode === 'card'}
              onClick={() => handleModeSwitch('card')}
              className={`min-w-0 min-h-[44px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
                mode === 'card'
                  ? 'bg-primary text-on-solid shadow-sm'
                  : 'text-ink-muted hover:text-ink-hover'
              }`}
            >
              Cartão
            </button>
            <button
              type="button"
              aria-pressed={mode === 'transfer'}
              onClick={() => handleModeSwitch('transfer')}
              className={`min-w-0 min-h-[44px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
                mode === 'transfer'
                  ? 'bg-accent text-on-accent shadow-sm'
                  : 'text-ink-muted hover:text-ink-hover'
              }`}
            >
              Transferência
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div className="sm:col-span-2">
              <label
                htmlFor="tx-title"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Descrição
              </label>
              <input
                id="tx-title"
                enterKeyHint="next"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => setTitle((prev) => formatTitleCaseBR(prev))}
                placeholder="Ex: Supermercado, Salário"
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>

            <div>
              <label
                htmlFor="tx-amount"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Valor (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
                >
                  R$
                </span>
                <input
                  id="tx-amount"
                  enterKeyHint="next"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) =>
                    setAmountInput(formatCurrencyInputLive(e.target.value))
                  }
                  placeholder="0,00"
                  className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="tx-date"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Data
              </label>
              <input
                id="tx-date"
                enterKeyHint="next"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>

            {mode !== 'transfer' && !splitEnabled && (
              <div className="sm:col-span-2">
                <span
                  id="tx-category-label"
                  className="block text-[13px] font-semibold text-ink-secondary mb-2"
                >
                  Categoria
                </span>
                {/* Campo com ícone+nome atual; toque abre a folha inferior
                    com busca e lista (CategoryPickerSheet). */}
                <button
                  type="button"
                  aria-labelledby="tx-category-label tx-category-value"
                  aria-haspopup="dialog"
                  aria-expanded={categorySheetOpen}
                  onClick={() => setCategorySheetOpen(true)}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-card border border-border bg-surface-subtle px-4 py-3 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle-hover focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft cursor-pointer"
                >
                  <span
                    className="lumen-cat-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                    style={categoryColorStyle(category)}
                  >
                    <SelectedCategoryIcon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span id="tx-category-value" className="min-w-0 flex-1 whitespace-normal break-words">
                    {category}
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden="true" />
                </button>
              </div>
            )}

            {mode === 'card' ? (
              <div>
                <label
                  htmlFor="tx-card"
                  className="block text-[13px] font-semibold text-ink-secondary mb-2"
                >
                  Cartão de Crédito
                </label>
                <select
                  id="tx-card"
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                >
                  {cards.length === 0 ? (
                    <option value="">Nenhum cartão cadastrado</option>
                  ) : (
                    cards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.issuer} · {c.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="tx-account"
                  className="block text-[13px] font-semibold text-ink-secondary mb-2"
                >
                  {mode === 'transfer' ? 'Conta de Origem' : 'Conta'}
                </label>
                <select
                  id="tx-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                >
                  {accounts.length === 0 ? (
                    <option value="">Nenhuma conta cadastrada</option>
                  ) : (
                    accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.institution} · {acc.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {mode === 'transfer' && (
              <div>
                <label
                  htmlFor="tx-target-account"
                  className="block text-[13px] font-semibold text-ink-secondary mb-2"
                >
                  Conta de Destino
                </label>
                <select
                  id="tx-target-account"
                  value={targetAccountId}
                  onChange={(e) => setTargetAccountId(e.target.value)}
                  className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.institution} · {acc.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="tx-status"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Situação
              </label>
              <select
                id="tx-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              >
                <option value="paid">
                  {mode === 'card'
                    ? 'Fatura paga'
                    : mode === 'income'
                    ? 'Recebido'
                    : 'Pago / Efetivado'}
                </option>
                <option value="pending">
                  {mode === 'card' ? 'Na fatura em aberto' : 'Pendente / Previsto'}
                </option>
              </select>
            </div>

            {mode === 'card' &&
              (() => {
                const selectedCard = cards.find((c) => c.id === cardId);
                const cycle = selectedCard
                  ? cardInvoiceCycleForDate(
                      selectedCard.closingDay,
                      selectedCard.dueDay,
                      date
                    )
                  : null;
                return cycle ? (
                  <p className="sm:col-span-2 text-xs leading-relaxed text-ink-muted">
                    Pela data, cai na fatura que fecha em{' '}
                    <span className="font-numbers font-semibold text-ink">
                      {formatFullDateBR(cycle.closingDate)}
                    </span>{' '}
                    e vence em{' '}
                    <span className="font-numbers font-semibold text-ink">
                      {formatFullDateBR(cycle.dueDate)}
                    </span>
                    .
                  </p>
                ) : null;
              })()}

            {mode === 'card' && (
              <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                <div>
                  <label
                    htmlFor="tx-inst-cur"
                    className="block text-[13px] font-semibold text-ink-secondary mb-2"
                  >
                    Parcela atual
                  </label>
                  <input
                    id="tx-inst-cur"
                    enterKeyHint="next"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={36}
                    value={installmentCurrent}
                    onChange={(e) => setInstallmentCurrent(e.target.value)}
                    className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-inst-tot"
                    className="block text-[13px] font-semibold text-ink-secondary mb-2"
                  >
                    Total parcelas
                  </label>
                  <input
                    id="tx-inst-tot"
                    enterKeyHint="next"
                    type="number"
                    inputMode="numeric"
                    min={2}
                    max={36}
                    placeholder="À vista"
                    value={installmentTotal}
                    onChange={(e) => setInstallmentTotal(e.target.value)}
                    className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                  />
                </div>
              </div>
            )}

            {mode === 'card' && installmentTotal && !editingTransaction && (
              <p className="sm:col-span-2 text-xs leading-relaxed text-ink-muted">
                O valor acima é o de cada parcela. Ao salvar, criamos as
                parcelas {installmentCurrent || '1'} a {installmentTotal} com
                datas mensais — as futuras ficam pendentes e entram nas
                próximas faturas.
              </p>
            )}

            {editingTransaction?.installmentGroupId &&
              installmentGroupSize > 1 && (
                <div className="sm:col-span-2">
                  <label
                    htmlFor="tx-inst-scope"
                    className="block text-[13px] font-semibold text-ink-secondary mb-2"
                  >
                    Aplicar alteração em
                  </label>
                  <select
                    id="tx-inst-scope"
                    value={installmentScope}
                    onChange={(e) =>
                      setInstallmentScope(e.target.value as InstallmentScope)
                    }
                    className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                  >
                    <option value="single">Só esta parcela</option>
                    <option value="future">Esta e as futuras</option>
                    <option value="all">
                      Todas as {installmentGroupSize} parcelas
                    </option>
                  </select>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                    Título, valor, categoria e cartão valem para o escopo;
                    data e situação mudam só nesta parcela.
                  </p>
                </div>
              )}

            {mode !== 'transfer' && !installmentTotal && (
              <div className="sm:col-span-2 rounded-card border border-border-subtle bg-surface-subtle p-3">
                <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-semibold text-ink-strong cursor-pointer">
                  <input
                    type="checkbox"
                    checked={splitEnabled}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setSplitEnabled(enabled);
                      if (enabled && splitRows.length === 0) {
                        setSplitRows([
                          { category, amountInput },
                          {
                            category:
                              categories.find((c) => c !== category) ??
                              category,
                            amountInput: '',
                          },
                        ]);
                      }
                    }}
                    className="rounded border-border accent-accent-border h-4 w-4"
                  />
                  <span>Dividir em categorias</span>
                </label>
                {splitEnabled && (
                  <div className="mt-2 grid gap-2">
                    {splitRows.map((row, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <select
                          aria-label={`Categoria da parte ${index + 1}`}
                          value={row.category}
                          onChange={(e) =>
                            setSplitRows((prev) =>
                              prev.map((r, i) =>
                                i === index
                                  ? { ...r, category: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="min-h-[44px] min-w-0 flex-1 rounded-control border border-border bg-card px-2.5 py-2 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                        >
                          {categories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label={`Valor da parte ${index + 1}`}
                          enterKeyHint="next"
                          type="text"
                          inputMode="decimal"
                          value={row.amountInput}
                          onChange={(e) =>
                            setSplitRows((prev) =>
                              prev.map((r, i) =>
                                i === index
                                  ? {
                                      ...r,
                                      amountInput: formatCurrencyInputLive(
                                        e.target.value
                                      ),
                                    }
                                  : r
                              )
                            )
                          }
                          placeholder="0,00"
                          className="min-h-[44px] w-28 shrink-0 rounded-control border border-border bg-card px-2.5 py-2 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                        />
                        {splitRows.length > 2 && (
                          <IconButton
                            type="button"
                            aria-label={`Remover parte ${index + 1}`}
                            onClick={() =>
                              setSplitRows((prev) =>
                                prev.filter((_, i) => i !== index)
                              )
                            }
                            className="text-ink-muted hover:text-ink-hover"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                        )}
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={splitRows.length >= 10}
                        onClick={() =>
                          setSplitRows((prev) => [
                            ...prev,
                            {
                              category:
                                categories.find(
                                  (c) => !prev.some((r) => r.category === c)
                                ) ?? category,
                              amountInput: '',
                            },
                          ])
                        }
                        className="inline-flex min-h-[44px] items-center rounded-control px-2 text-xs font-semibold text-accent-text-deep cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring disabled:opacity-50"
                      >
                        + Adicionar parte
                      </button>
                      <p className="text-xs text-ink-muted" aria-live="polite">
                        Partes:{' '}
                        <span className="font-numbers font-semibold text-ink">
                          {formatCentsToInput(
                            splitRows.reduce(
                              (sum, row) =>
                                sum +
                                (parseBRLInputToCents(row.amountInput) ?? 0),
                              0
                            )
                          )}
                        </span>{' '}
                        de{' '}
                        <span className="font-numbers font-semibold text-ink">
                          {amountInput || '0,00'}
                        </span>
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2 flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink-strong cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="rounded border-border accent-accent-border h-4 w-4"
                />
                <span>Lançamento fixo / recorrente mensal</span>
              </label>
              <span className="text-xs text-ink-muted">
                Gera pendente todo mês
              </span>
            </div>
          </div>

          {error && <p role="alert" className="text-xs font-medium text-danger-text">{error}</p>}

          </div>

          <div className="lumen-modal-footer pt-2 grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3 [&>*]:min-w-0">
            <UnsavedIndicator
              show={dirty}
              className="col-span-2 sm:col-span-1 sm:mr-auto"
            />
            <Button variant="secondary" size="md"
              type="button"
              onClick={guard.requestClose}
              className="sm:px-5 text-ink-muted"
            >
              Cancelar
            </Button>
            <Button size="md"
              type="submit"
              className="sm:px-6"
            >
              {editingTransaction ? 'Salvar alterações' : 'Confirmar'}
            </Button>
          </div>
        </form>
      </div>
    </div>
    <DiscardChangesDialog
      open={guard.confirmOpen}
      onContinue={guard.continueEditing}
      onDiscard={guard.discardAndClose}
    />
    <CategoryPickerSheet
      open={categorySheetOpen && mode !== 'transfer'}
      categories={categories}
      customCategories={customCategories}
      selected={category}
      onSelect={setCategory}
      onClose={() => setCategorySheetOpen(false)}
    />
    </ModalPortal>
  );
};
