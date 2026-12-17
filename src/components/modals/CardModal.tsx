import { Button, IconButton } from '../ui/Button';
import {
  DiscardChangesDialog,
  UnsavedIndicator,
  useDiscardGuard,
} from '../ui/UnsavedChanges';
import React, { useEffect, useRef, useState } from 'react';
import { useModalA11y } from '../useModalA11y';
import { ModalPortal } from '../ModalPortal';
import { X } from 'lucide-react';
import type { CardNetwork, CreditCard } from '../../types/lumen';
import {
  formatCentsToInput,
  formatCurrencyInputLive,
  formatTitleCaseBR,
  parseBRLInputToCents,
} from '../../utils/formatters';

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

  // Snapshot como abriu: fechar sujo pede confirmação de descarte;
  // limpo fecha direto e salvar chama onClose direto.
  const initialSnapshotRef = useRef<string | null>(null);
  const dirty =
    open &&
    initialSnapshotRef.current !== null &&
    initialSnapshotRef.current !== JSON.stringify([name, issuer, lastFour, network, limitInput, closingDay, dueDay]);
  const guard = useDiscardGuard({ active: open, dirty, onClose });
  const dialogRef = useModalA11y<HTMLDivElement>(open, guard.requestClose);
  const submittedRef = useRef(false);
  useEffect(() => {
    if (open) submittedRef.current = false;
  }, [open]);
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedForRef.current = null;
      initialSnapshotRef.current = null;
      return;
    }
    const initKey = editingCard ? `edit:${editingCard.id}` : 'new';
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;
    const initial = editingCard
      ? {
          name: editingCard.name,
          issuer: editingCard.issuer,
          lastFour: editingCard.lastFour,
          network: editingCard.network,
          limitInput: formatCentsToInput(editingCard.limitCents),
          closingDay: String(editingCard.closingDay),
          dueDay: String(editingCard.dueDay),
        }
      : {
          name: '',
          issuer: '',
          lastFour: '',
          network: 'Mastercard' as CardNetwork,
          limitInput: '',
          closingDay: '10',
          dueDay: '17',
        };
    setName(initial.name);
    setIssuer(initial.issuer);
    setLastFour(initial.lastFour);
    setNetwork(initial.network);
    setLimitInput(initial.limitInput);
    setClosingDay(initial.closingDay);
    setDueDay(initial.dueDay);
    initialSnapshotRef.current = JSON.stringify(Object.values(initial));
    setError('');
  }, [open, editingCard]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;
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
    if (
      !Number.isInteger(cDay) || cDay < 1 || cDay > 31 ||
      !Number.isInteger(dDay) || dDay < 1 || dDay > 31
    ) {
      setError('Os dias de fechamento e vencimento devem estar entre 1 e 31.');
      return;
    }

    const digits = lastFour.replace(/\D/g, '');
    if (digits.length !== 4) {
      setError('Informe os 4 últimos dígitos do cartão.');
      return;
    }

    submittedRef.current = true;
    onSave(
      {
        name: name.trim(),
        issuer: issuer.trim(),
        lastFour: digits,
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
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-card-title"
    >
      <div ref={dialogRef} className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden">
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 28 28" className="h-8 w-8 shrink-0 text-accent-text-bright" fill="none" aria-hidden="true">
              <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="47 16" transform="rotate(-25 14 14)" />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
          <h2
            id="modal-card-title"
            className="font-display text-base sm:text-lg font-bold text-ink"
          >
            {editingCard ? 'Editar Cartão' : 'Novo Cartão de Crédito'}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="card-issuer"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Banco / Emissor
              </label>
              <input
                id="card-issuer"
                enterKeyHint="next"
                type="text"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                onBlur={() => setIssuer((prev) => formatTitleCaseBR(prev))}
                placeholder="Ex: Nubank, Itaú"
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
            <div>
              <label
                htmlFor="card-name"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Apelido / Modelo
              </label>
              <input
                id="card-name"
                enterKeyHint="next"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
                placeholder="Ex: Platinum, Black"
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="card-network"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Bandeira
              </label>
              <select
                id="card-network"
                value={network}
                onChange={(e) => setNetwork(e.target.value as CardNetwork)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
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
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                4 últimos dígitos
              </label>
              <input
                id="card-digits"
                enterKeyHint="next"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value.replace(/\D/g, ''))}
                placeholder="0000"
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="card-limit"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Limite Total (R$)
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
              >
                R$
              </span>
              <input
                id="card-limit"
                enterKeyHint="next"
                type="text"
                inputMode="decimal"
                value={limitInput}
                onChange={(e) =>
                  setLimitInput(formatCurrencyInputLive(e.target.value))
                }
                placeholder="0,00"
                className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="card-closing"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Dia de fechamento
              </label>
              <input
                id="card-closing"
                enterKeyHint="next"
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                value={closingDay}
                onChange={(e) => setClosingDay(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>

            <div>
              <label
                htmlFor="card-due"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Dia de vencimento
              </label>
              <input
                id="card-due"
                enterKeyHint="done"
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
          </div>

          {error && <p role="alert" className="text-xs font-medium text-danger-text">{error}</p>}

          </div>

          <div className="lumen-modal-footer pt-4 border-t border-border-subtle grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3 [&>*]:min-w-0">
            <UnsavedIndicator
              show={dirty}
              className="col-span-2 sm:col-span-1 sm:mr-auto"
            />
            <Button variant="secondary" size="md"
              type="button"
              onClick={guard.requestClose}
              className="text-ink-muted"
            >
              Cancelar
            </Button>
            <Button size="md"
              type="submit"
              
            >
              {editingCard ? 'Salvar cartão' : 'Adicionar cartão'}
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
    </ModalPortal>
  );
};
