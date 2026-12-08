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
      setTargetAccountId(editingTransaction.targetAccountId ?? accounts[1]?.id ?? accounts[0]?.id ?? '');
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

  const categories =
    mode === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-tx-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <h2
            id="modal-tx-title"
            className="font-display text-lg font-semibold text-slate-900 dark:text-white"
          >
            {editingTransaction ? 'Editar Lançamento' : 'Novo Lançamento'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Mobills-style Colored Type Switch */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handleModeSwitch('expense')}
              className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'expense'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Despesa
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('income')}
              className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'income'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Receita
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('card')}
              className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'card'
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Cartão
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('transfer')}
              className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'transfer'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Transferência
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="tx-title"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Descrição
              </label>
              <input
                id="tx-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Supermercado, Salário, Conta de luz"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>

            <div>
              <label
                htmlFor="tx-amount"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Valor (R$)
              </label>
              <input
                id="tx-amount"
                type="text"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0,00"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>

            <div>
              <label
                htmlFor="tx-date"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Data
              </label>
              <input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>

            {mode !== 'transfer' && (
              <div>
                <label
                  htmlFor="tx-category"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Categoria
                </label>
                <select
                  id="tx-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Cartão de Crédito
                </label>
                <select
                  id="tx-card"
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {mode === 'transfer' ? 'Conta de Origem' : 'Conta'}
                </label>
                <select
                  id="tx-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Conta de Destino
                </label>
                <select
                  id="tx-target-account"
                  value={targetAccountId}
                  onChange={(e) => setTargetAccountId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Situação
              </label>
              <select
                id="tx-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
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
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Parcela atual
                  </label>
                  <input
                    id="tx-inst-cur"
                    type="number"
                    min={1}
                    max={36}
                    value={installmentCurrent}
                    onChange={(e) => setInstallmentCurrent(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tx-inst-tot"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Total parcelas
                  </label>
                  <input
                    id="tx-inst-tot"
                    type="number"
                    min={2}
                    max={36}
                    placeholder="À vista"
                    value={installmentTotal}
                    onChange={(e) => setInstallmentTotal(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="sm:col-span-2 flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 accent-violet-600"
                />
                <span>Lançamento fixo / recorrente mensal</span>
              </label>
            </div>
          </div>

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
          )}

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              {editingTransaction ? 'Salvar alterações' : 'Confirmar lançamento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
