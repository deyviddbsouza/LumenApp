import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Account, AccountKind } from '../../types/lumen';
import { formatCentsToInput, parseBRLInputToCents } from '../../utils/formatters';

interface AccountModalProps {
  open: boolean;
  editingAccount?: Account | null;
  onClose: () => void;
  onSave: (account: Omit<Account, 'id'>, existingId?: string) => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  editingAccount,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [kind, setKind] = useState<AccountKind>('checking');
  const [initialBalanceInput, setInitialBalanceInput] = useState('0,00');
  const [yieldLabel, setYieldLabel] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingAccount) {
      setName(editingAccount.name);
      setInstitution(editingAccount.institution);
      setKind(editingAccount.kind);
      setInitialBalanceInput(formatCentsToInput(editingAccount.initialBalanceCents));
      setYieldLabel(editingAccount.yieldLabel ?? '');
    } else {
      setName('');
      setInstitution('');
      setKind('checking');
      setInitialBalanceInput('0,00');
      setYieldLabel('');
    }
    setError('');
  }, [open, editingAccount]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const balanceCents = parseBRLInputToCents(initialBalanceInput);
    if (!institution.trim() || !name.trim()) {
      setError('Preencha a instituição e o nome da conta.');
      return;
    }
    if (balanceCents === null) {
      setError('Informe um saldo inicial numérico válido.');
      return;
    }

    onSave(
      {
        name: name.trim(),
        institution: institution.trim(),
        kind,
        initialBalanceCents: balanceCents,
        yieldLabel: yieldLabel.trim() || undefined,
      },
      editingAccount?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-acc-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <h2
            id="modal-acc-title"
            className="font-display text-lg font-semibold text-slate-900 dark:text-white"
          >
            {editingAccount ? 'Editar Conta' : 'Nova Conta'}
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
          <div>
            <label
              htmlFor="acc-inst"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Banco ou Instituição
            </label>
            <input
              id="acc-inst"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Ex: Nubank, Itaú, Inter, Carteira"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div>
            <label
              htmlFor="acc-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Nome da Conta
            </label>
            <input
              id="acc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Conta Principal, Reserva"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="acc-kind"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Tipo
              </label>
              <select
                id="acc-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as AccountKind)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              >
                <option value="checking">Conta Corrente</option>
                <option value="savings">Poupança / Reserva</option>
                <option value="investment">Investimentos</option>
                <option value="wallet">Carteira / Dinheiro</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="acc-balance"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Saldo Inicial (R$)
              </label>
              <input
                id="acc-balance"
                type="text"
                value={initialBalanceInput}
                onChange={(e) => setInitialBalanceInput(e.target.value)}
                placeholder="0,00"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="acc-yield"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Rendimento ou observação (opcional)
            </label>
            <input
              id="acc-yield"
              type="text"
              value={yieldLabel}
              onChange={(e) => setYieldLabel(e.target.value)}
              placeholder="Ex: 100% CDI"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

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
              {editingAccount ? 'Salvar conta' : 'Criar conta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
