import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type {
  Account,
  CreditCard,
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

interface TransactionModalProps {
  open: boolean;
  accounts: Account[];
  cards: CreditCard[];
  editingTransaction?: Transaction | null;
  defaultMode?: 'expense' | 'income' | 'card' | 'transfer';
  onClose: () => void;
  onSave: (tx: Omit<Transaction, 'id'>, existingId?: string) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  accounts,
  cards,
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

  useEffect(() => {
    if (!open) return;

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
        ? INCOME_CATEGORIES[0]
        : defaultMode === 'transfer'
        ? 'Transferência'
        : EXPENSE_CATEGORIES[0]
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

  const handleModeSwitch = (next: 'expense' | 'income' | 'card' | 'transfer') => {
    setMode(next);
    setError('');
    if (next === 'income') {
      if (!INCOME_CATEGORIES.includes(category)) setCategory(INCOME_CATEGORIES[0]);
      setStatus('paid');
    } else if (next === 'transfer') {
      setCategory('Transferência');
      setStatus('paid');
    } else if (next === 'card') {
      if (!EXPENSE_CATEGORIES.includes(category)) setCategory(EXPENSE_CATEGORIES[0]);
      if (!cardId && cards[0]) setCardId(cards[0].id);
      if (!editingTransaction) setStatus('pending');
    } else {
      if (!EXPENSE_CATEGORIES.includes(category)) setCategory(EXPENSE_CATEGORIES[0]);
      if (!editingTransaction) setStatus('paid');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amountCents = parseBRLInputToCents(amountInput);

    if (!title.trim()) {
      setError('Informe uma descrição para o lançamento.');
      return;
    }
    if (!amountCents || amountCents <= 0) {
      setError('Informe um valor válido maior que zero.');
      return;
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

  const categories = mode === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1F0E05]/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-tx-title"
    >
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl border border-[#E6DDD3] bg-white p-4 sm:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3.5 sm:pb-4 border-b border-[#EFE7DE]">
          <h2
            id="modal-tx-title"
            className="font-display text-base sm:text-lg font-bold text-[#2B170C]"
          >
            {editingTransaction ? 'Editar Lançamento' : 'Novo Lançamento'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="p-2 sm:p-1.5 rounded-lg text-[#8C6D56] hover:text-[#2B170C] hover:bg-[#FAF7F3] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#F5EFE8] border border-[#E6DDD3]">
            <button
              type="button"
              onClick={() => handleModeSwitch('expense')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'expense'
                  ? 'bg-rose-700 text-white'
                  : 'text-[#5C4636] hover:text-[#2B170C]'
              }`}
            >
              Despesa
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('income')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'income'
                  ? 'bg-emerald-700 text-white'
                  : 'text-[#5C4636] hover:text-[#2B170C]'
              }`}
            >
              Receita
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('card')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'card'
                  ? 'bg-[#5C2E14] text-white'
                  : 'text-[#5C4636] hover:text-[#2B170C]'
              }`}
            >
              Cartão
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('transfer')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'transfer'
                  ? 'bg-[#783B17] text-white'
                  : 'text-[#5C4636] hover:text-[#2B170C]'
              }`}
            >
              Transferência
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="tx-title"
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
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
                className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
              />
            </div>

            <div>
              <label
                htmlFor="tx-amount"
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                Valor (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-[#7A5E4B]"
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
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] pl-9 pr-3 py-2 text-sm font-mono tabular-nums text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="tx-date"
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                Data
              </label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm font-mono text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
              />
            </div>

            {mode !== 'transfer' && (
              <div>
                <label
                  htmlFor="tx-category"
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
                >
                  Categoria
                </label>
                <select
                  id="tx-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
                >
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode === 'card' ? (
              <div>
                <label
                  htmlFor="tx-card"
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
                >
                  Cartão de Crédito
                </label>
                <select
                  id="tx-card"
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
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
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
                >
                  {mode === 'transfer' ? 'Conta de Origem' : 'Conta'}
                </label>
                <select
                  id="tx-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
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
                  className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
                >
                  Conta de Destino
                </label>
                <select
                  id="tx-target-account"
                  value={targetAccountId}
                  onChange={(e) => setTargetAccountId(e.target.value)}
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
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
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                Situação
              </label>
              <select
                id="tx-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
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
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="tx-inst-cur"
                    className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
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
                    className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm font-mono text-[#231710] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-inst-tot"
                    className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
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
                    className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm font-mono text-[#231710] focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="sm:col-span-2 flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#3E2B1E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="rounded border-[#DDD1C4] accent-[#5C2E14]"
                />
                <span>Lançamento fixo / recorrente mensal</span>
              </label>
            </div>
          </div>

          {error && <p className="text-xs text-rose-700">{error}</p>}

          <div className="pt-4 border-t border-[#EFE7DE] grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 rounded-lg border border-[#E2D6C8] sm:border-transparent text-xs font-semibold text-[#5C4636] hover:bg-[#FAF7F3] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 py-2 rounded-lg bg-[#5C2E14] hover:bg-[#46220D] text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {editingTransaction ? 'Salvar alterações' : 'Confirmar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
