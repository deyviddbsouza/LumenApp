import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { Account, AccountKind } from '../../types/lumen';
import {
  formatCentsToInput,
  formatCurrencyInputLive,
  formatTitleCaseBR,
  parseBRLInputToCents,
} from '../../utils/formatters';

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1F0E05]/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-acc-title"
    >
      <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-[#E6DDD3] bg-white p-4 sm:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3.5 sm:pb-4 border-b border-[#EFE7DE]">
          <h2
            id="modal-acc-title"
            className="font-display text-base sm:text-lg font-bold text-[#2B170C]"
          >
            {editingAccount ? 'Editar Conta' : 'Nova Conta'}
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
          <div>
            <label
              htmlFor="acc-inst"
              className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
            >
              Banco ou Instituição
            </label>
            <input
              id="acc-inst"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              onBlur={() => setInstitution((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Nubank, Itaú, Inter, Carteira"
              className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
            />
          </div>

          <div>
            <label
              htmlFor="acc-name"
              className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
            >
              Nome da Conta
            </label>
            <input
              id="acc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Conta Principal, Reserva"
              className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="acc-kind"
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                Tipo
              </label>
              <select
                id="acc-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as AccountKind)}
                className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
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
                className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
              >
                Saldo Inicial (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-[#7A5E4B]"
                >
                  R$
                </span>
                <input
                  id="acc-balance"
                  type="text"
                  inputMode="decimal"
                  value={initialBalanceInput}
                  onChange={(e) =>
                    setInitialBalanceInput(
                      formatCurrencyInputLive(e.target.value, {
                        allowNegative: true,
                      })
                    )
                  }
                  placeholder="0,00"
                  className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] pl-9 pr-3 py-2 text-sm font-mono tabular-nums text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="acc-yield"
              className="block text-xs font-semibold text-[#3E2B1E] mb-1.5"
            >
              Rendimento ou observação (opcional)
            </label>
            <input
              id="acc-yield"
              type="text"
              value={yieldLabel}
              onChange={(e) => setYieldLabel(e.target.value)}
              placeholder="Ex: 100% CDI"
              className="w-full rounded-lg border border-[#DDD1C4] bg-[#FAF7F3] px-3 py-2 text-sm text-[#231710] focus:outline-none focus:ring-2 focus:ring-[#5C2E14]/35"
            />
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
              {editingAccount ? 'Salvar conta' : 'Criar conta'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
