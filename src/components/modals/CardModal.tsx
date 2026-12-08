import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CardNetwork, CreditCard } from '../../types/lumen';
import { formatCentsToInput, parseBRLInputToCents } from '../../utils/formatters';

interface CardModalProps {
  open: boolean;
  editingCard?: CreditCard | null;
  onClose: () => void;
  onSave: (card: Omit<CreditCard, 'id'>, existingId?: string) => void;
}

export const CardModal: React.FC<CardModalProps> = ({
  open,
  editingCard,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [issuer, setIssuer] = useState('');
  const [lastFour, setLastFour] = useState('');
  const [network, setNetwork] = useState<CardNetwork>('Mastercard');
  const [limitInput, setLimitInput] = useState('');
  const [closingDay, setClosingDay] = useState('10');
  const [dueDay, setDueDay] = useState('17');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingCard) {
      setName(editingCard.name);
      setIssuer(editingCard.issuer);
      setLastFour(editingCard.lastFour);
      setNetwork(editingCard.network);
      setLimitInput(formatCentsToInput(editingCard.limitCents));
      setClosingDay(String(editingCard.closingDay));
      setDueDay(String(editingCard.dueDay));
    } else {
      setName('');
      setIssuer('');
      setLastFour('');
      setNetwork('Mastercard');
      setLimitInput('');
      setClosingDay('10');
      setDueDay('17');
    }
    setError('');
  }, [open, editingCard]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const limitCents = parseBRLInputToCents(limitInput);
    const cDay = Number(closingDay);
    const dDay = Number(dueDay);

    if (!issuer.trim() || !name.trim()) {
      setError('Informe o emissor e o nome do cartão.');
      return;
    }
    if (!limitCents || limitCents <= 0) {
      setError('Informe um limite de crédito válido.');
      return;
    }
    if (cDay < 1 || cDay > 31 || dDay < 1 || dDay > 31) {
      setError('Os dias de fechamento e vencimento devem estar entre 1 e 31.');
      return;
    }

    onSave(
      {
        name: name.trim(),
        issuer: issuer.trim(),
        lastFour: lastFour.replace(/\D/g, '').slice(-4).padStart(4, '0'),
        network,
        limitCents,
        closingDay: cDay,
        dueDay: dDay,
      },
      editingCard?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-card-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <h2
            id="modal-card-title"
            className="font-display text-lg font-semibold text-slate-900 dark:text-white"
          >
            {editingCard ? 'Editar Cartão' : 'Novo Cartão de Crédito'}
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
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="card-issuer"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Banco / Emissor
              </label>
              <input
                id="card-issuer"
                type="text"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="Ex: Nubank, Itaú"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
            <div>
              <label
                htmlFor="card-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Apelido / Modelo
              </label>
              <input
                id="card-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Platinum, Black"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="card-network"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Bandeira
              </label>
              <select
                id="card-network"
                value={network}
                onChange={(e) => setNetwork(e.target.value as CardNetwork)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              >
                <option value="Mastercard">Mastercard</option>
                <option value="Visa">Visa</option>
                <option value="Elo">Elo</option>
                <option value="Amex">Amex</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="card-digits"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                4 últimos dígitos
              </label>
              <input
                id="card-digits"
                type="text"
                maxLength={4}
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value.replace(/\D/g, ''))}
                placeholder="0000"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="card-limit"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Limite Total (R$)
            </label>
            <input
              id="card-limit"
              type="text"
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              placeholder="5.000,00"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="card-closing"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Dia de fechamento
              </label>
              <input
                id="card-closing"
                type="number"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>

            <div>
              <label
                htmlFor="card-due"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Dia de vencimento
              </label>
              <input
                id="card-due"
                type="number"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/40"
              />
            </div>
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
              {editingCard ? 'Salvar cartão' : 'Adicionar cartão'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
