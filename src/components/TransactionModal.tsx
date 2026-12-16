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
  formatTitleCaseBR,
  getTodayISO,
  parseBRLInputToCents,
} from '../utils/formatters';
import { categoryNamesForKind } from '../utils/categories';
import { categoryColorStyle, categoryIcon } from './categoryIcons';
import { CategoryPickerSheet } from './CategoryPickerSheet';

interface TransactionModalProps {
  open: boolean;
  accounts: Account[];
  cards: CreditCard[];
  customCategories?: CustomCategory[];
  editingTransaction?: Transaction | null;
  defaultMode?: 'expense' | 'income' | 'card' | 'transfer';
  onClose: () => void;
  onSave: (tx: Omit<Transaction, 'id'>, existingId?: string) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  accounts,
  cards,
  customCategories,
  editingTransaction,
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
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);

  const dialogRef = useModalA11y<HTMLDivElement>(open, onClose);
  const submittedRef = useRef(false);
  useEffect(() => {
    if (open) submittedRef.current = false;
  }, [open]);
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      setCategorySheetOpen(false);
      initializedForRef.current = null;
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
      const nextMode =
        editingTransaction.type === 'transfer'
          ? 'transfer'
          : editingTransaction.type === 'income'
          ? 'income'
          : editingTransaction.cardId
          ? 'card'
          : 'expense';

      setMode(nextMode);
      setTitle(editingTransaction.title);
      setAmountInput(formatCentsToInput(editingTransaction.amountCents));
      setCategory(editingTransaction.category);
      setAccountId(editingTransaction.accountId);
      setTargetAccountId(
        editingTransaction.targetAccountId ?? accounts[1]?.id ?? accounts[0]?.id ?? ''
      );
      setCardId(editingTransaction.cardId ?? cards[0]?.id ?? '');
      setDate(editingTransaction.date);
      setStatus(editingTransaction.status);
      setIsRecurring(Boolean(editingTransaction.isRecurring));
      setInstallmentCurrent(String(editingTransaction.installmentCurrent ?? 1));
      setInstallmentTotal(
        editingTransaction.installmentTotal ? String(editingTransaction.installmentTotal) : ''
      );
      setNotes(editingTransaction.notes ?? '');
      setError('');
      return;
    }

    setMode(defaultMode);
    setTitle('');
    setAmountInput('');
    setCategory(
      defaultMode === 'income'
        ? (INCOME_CATEGORIES[0] ?? '')
        : defaultMode === 'transfer'
        ? 'Transferência'
        : (EXPENSE_CATEGORIES[0] ?? '')
    );
    setAccountId(accounts[0]?.id ?? '');
    setTargetAccountId(accounts[1]?.id ?? accounts[0]?.id ?? '');
    setCardId(cards[0]?.id ?? '');
    setDate(getTodayISO());
    setStatus(defaultMode === 'card' ? 'pending' : 'paid');
    setIsRecurring(false);
    setInstallmentCurrent('1');
    setInstallmentTotal('');
    setNotes('');
    setError('');
  }, [open, editingTransaction, defaultMode, accounts, cards]);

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

    const parsedTotal = installmentTotal ? Number(installmentTotal) : undefined;
    const parsedCurrent = parsedTotal ? Math.max(1, Number(installmentCurrent) || 1) : undefined;

    submittedRef.current = true;
    onSave(
      {
        title: title.trim(),
        amountCents,
        type,
        category: mode === 'transfer' ? 'Transferência' : category,
        accountId: mode === 'card' ? accounts[0]?.id ?? '' : accountId,
        targetAccountId: mode === 'transfer' ? targetAccountId : undefined,
        cardId: mode === 'card' ? cardId : undefined,
        date,
        status,
        isRecurring,
        installmentCurrent: parsedCurrent,
        installmentTotal: parsedTotal,
        notes: notes.trim() || undefined,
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
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="lumen-modal-form min-w-0">
          <div className="lumen-modal-scroll space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-full bg-surface-muted [&>*]:min-w-0">
            <button
              type="button"
              aria-pressed={mode === 'expense'}
              onClick={() => handleModeSwitch('expense')}
              className={`min-w-0 min-h-[40px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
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
              className={`min-w-0 min-h-[40px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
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
              className={`min-w-0 min-h-[40px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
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
              className={`min-w-0 min-h-[40px] px-1 py-2.5 text-xs font-bold rounded-full transition-colors cursor-pointer ${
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
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => setTitle((prev) => formatTitleCaseBR(prev))}
                placeholder="Ex: Supermercado, Salário, Conta de luz"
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
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>

            {mode !== 'transfer' && (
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
            </div>
          </div>

          {error && <p role="alert" className="text-xs font-medium text-danger-text">{error}</p>}

          </div>

          <div className="lumen-modal-footer pt-2 grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3 [&>*]:min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] px-3 sm:px-5 py-3 rounded-full border border-border text-sm font-semibold text-ink-muted hover:bg-surface-subtle-hover cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[48px] px-3 sm:px-6 py-3 rounded-full bg-accent hover:bg-accent-hover text-sm font-bold text-on-accent transition-colors cursor-pointer"
            >
              {editingTransaction ? 'Salvar alterações' : 'Confirmar'}
            </button>
          </div>
        </form>
      </div>
    </div>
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
