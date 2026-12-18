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

  // Snapshot como abriu: fechar sujo pede confirmação de descarte;
  // limpo fecha direto e salvar chama onClose direto.
  const initialSnapshotRef = useRef<string | null>(null);
  const dirty =
    open &&
    initialSnapshotRef.current !== null &&
    initialSnapshotRef.current !== JSON.stringify([name, institution, kind, initialBalanceInput, yieldLabel]);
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
    const initKey = editingAccount ? `edit:${editingAccount.id}` : 'new';
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;
    const initial = editingAccount
      ? {
          name: editingAccount.name,
          institution: editingAccount.institution,
          kind: editingAccount.kind,
          initialBalanceInput: formatCentsToInput(
            editingAccount.initialBalanceCents
          ),
          yieldLabel: editingAccount.yieldLabel ?? '',
        }
      : {
          name: '',
          institution: '',
          kind: 'checking' as AccountKind,
          initialBalanceInput: '0,00',
          yieldLabel: '',
        };
    setName(initial.name);
    setInstitution(initial.institution);
    setKind(initial.kind);
    setInitialBalanceInput(initial.initialBalanceInput);
    setYieldLabel(initial.yieldLabel);
    initialSnapshotRef.current = JSON.stringify(Object.values(initial));
    setError('');
  }, [open, editingAccount]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;
    const balanceCents = parseBRLInputToCents(initialBalanceInput);
    if (!institution.trim() || !name.trim()) {
      setError('Preencha a instituição e o nome da conta.');
      return;
    }
    if (balanceCents === null) {
      setError('Informe um saldo inicial numérico válido.');
      return;
    }

    submittedRef.current = true;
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
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-acc-title"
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
            id="modal-acc-title"
            className="font-display text-base sm:text-lg font-bold text-ink"
          >
            {editingAccount ? 'Editar Conta' : 'Nova Conta'}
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
          <div>
            <label
              htmlFor="acc-inst"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Banco ou Instituição
            </label>
            <input
              id="acc-inst"
              enterKeyHint="next"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              onBlur={() => setInstitution((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Nubank, Itaú, Inter"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
          </div>

          <div>
            <label
              htmlFor="acc-name"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Nome da Conta
            </label>
            <input
              id="acc-name"
              enterKeyHint="next"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Conta Principal, Reserva"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="acc-kind"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Tipo
              </label>
              <select
                id="acc-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as AccountKind)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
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
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Saldo Inicial (R$)
              </label>
              {editingAccount && (
                <p className="mb-2 text-xs text-ink-muted">
                  É o ponto de partida do histórico. Para corrigir o saldo
                  de hoje sem mexer nele, use “Ajustar saldo” em Contas.
                </p>
              )}
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
                >
                  R$
                </span>
                <input
                  id="acc-balance"
                  enterKeyHint="next"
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
                  className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="acc-yield"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Rendimento ou observação (opcional)
            </label>
            <input
              id="acc-yield"
              enterKeyHint="done"
              type="text"
              value={yieldLabel}
              onChange={(e) => setYieldLabel(e.target.value)}
              placeholder="Ex: 100% CDI"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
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
              {editingAccount ? 'Salvar conta' : 'Criar conta'}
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
