import React from 'react';
import {
  ShieldAlert,
} from 'lucide-react';
import type { ProfileViewProps } from './profileTypes';
import type { ProfileForm } from './useProfileForm';

interface ControleContaSectionProps {
  form: ProfileForm;
  onClearFinancialData: ProfileViewProps['onClearFinancialData'];
}

export const ControleContaSection: React.FC<ControleContaSectionProps> = ({ form, onClearFinancialData }) => {
  const {
    setProfileFeedback,
    confirmDeleteAccount,
    setConfirmDeleteAccount,
    deletePhrase,
    setDeletePhrase,
    deletingAccount,
    handleDeleteAccount,
  } = form;
  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
        <div className="h-8 w-8 rounded-chip bg-ink-overlay-10 text-ink flex items-center justify-center shrink-0">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-ink">
            Controle da Conta
          </h3>
          <p className="text-xs text-ink-muted">
            Gerencie sua sessão e os dados da sua conta
          </p>
        </div>
      </div>

      <div className="pt-3 border-t border-border-subtle space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={async () => {
              // Confirmation happens in the App-level modal.
              const cleared = await onClearFinancialData();
              if (cleared) {
                setProfileFeedback({
                  type: 'ok',
                  text: 'Seus dados financeiros foram zerados.',
                });
              }
            }}
            className="text-xs font-medium text-ink-muted hover:text-expense-text-hover cursor-pointer"
          >
            Apagar apenas lançamentos, contas e cartões
          </button>

          {!confirmDeleteAccount && (
            <button
              type="button"
              onClick={() => setConfirmDeleteAccount(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-expense-text hover:underline cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excluir minha conta</span>
            </button>
          )}
        </div>

        {confirmDeleteAccount && (
          <div className="rounded-control border border-expense-border bg-expense-tint p-3.5 space-y-2.5">
            <p className="text-xs text-expense-text-strong font-medium">
              Esta ação apaga permanentemente seu perfil, informações e todos os dados financeiros. Digite <strong>EXCLUIR</strong> para confirmar:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="EXCLUIR"
                className="rounded-chip border border-expense-border-strong bg-card px-3 py-1.5 text-xs font-mono text-expense-text-deep focus:outline-none"
              />
              <button
                type="button"
                disabled={
                  deletingAccount ||
                  deletePhrase.trim().toUpperCase() !== 'EXCLUIR'
                }
                onClick={handleDeleteAccount}
                className="rounded-chip bg-expense-strong hover:bg-expense disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-on-solid cursor-pointer"
              >
                {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteAccount(false);
                  setDeletePhrase('');
                }}
                className="text-xs text-expense-text px-2 py-1 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
