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
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#F1F5F9]">
        <div className="h-8 w-8 rounded-lg bg-[#0F172A]/10 text-[#0F172A] flex items-center justify-center shrink-0">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Controle da Conta
          </h3>
          <p className="text-xs text-[#475569]">
            Gerencie sua sessão e os dados da sua conta
          </p>
        </div>
      </div>

      <div className="pt-3 border-t border-[#F1F5F9] space-y-3">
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
            className="text-xs font-medium text-[#475569] hover:text-rose-700 cursor-pointer"
          >
            Apagar apenas lançamentos, contas e cartões
          </button>

          {!confirmDeleteAccount && (
            <button
              type="button"
              onClick={() => setConfirmDeleteAccount(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excluir minha conta</span>
            </button>
          )}
        </div>

        {confirmDeleteAccount && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-2.5">
            <p className="text-xs text-rose-800 font-medium">
              Esta ação apaga permanentemente seu perfil, informações e todos os dados financeiros. Digite <strong>EXCLUIR</strong> para confirmar:
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="EXCLUIR"
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-mono text-rose-900 focus:outline-none"
              />
              <button
                type="button"
                disabled={
                  deletingAccount ||
                  deletePhrase.trim().toUpperCase() !== 'EXCLUIR'
                }
                onClick={handleDeleteAccount}
                className="rounded-lg bg-rose-700 hover:bg-rose-600 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteAccount(false);
                  setDeletePhrase('');
                }}
                className="text-xs text-rose-700 px-2 py-1 cursor-pointer"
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
