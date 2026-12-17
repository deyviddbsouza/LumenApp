import { Button } from '../../ui/Button';
import {
  CapsLockWarning,
  joinDescribedBy,
  useCapsLockWarning,
} from '../../ui/CapsLockWarning';
import React from 'react';
import {
  KeyRound,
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
    deletePassword,
    setDeletePassword,
    deletePasswordError,
    setDeletePasswordError,
    deletePasswordRef,
    deletingAccount,
    handleDeleteAccount,
  } = form;
  const capsDelete = useCapsLockWarning('delete-account-password');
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
            className="text-xs font-medium text-ink-muted hover:text-danger-text-hover cursor-pointer"
          >
            Apagar apenas lançamentos, contas e cartões
          </button>

          {!confirmDeleteAccount && (
            <button
              type="button"
              onClick={() => setConfirmDeleteAccount(true)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-danger-text hover:underline cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Excluir minha conta</span>
            </button>
          )}
        </div>

        {confirmDeleteAccount && (
          <div className="rounded-control border border-danger-border bg-danger-tint p-3.5 space-y-3">
            <p className="text-xs text-danger-text-strong font-medium">
              Esta ação apaga permanentemente seu perfil, informações e todos os dados financeiros. Digite <strong>EXCLUIR</strong> e informe sua senha atual para confirmar:
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="delete-account-phrase"
                className="text-xs font-semibold text-danger-text-strong"
              >
                Digite EXCLUIR
              </label>
              <input
                id="delete-account-phrase"
                enterKeyHint="next"
                type="text"
                autoComplete="off"
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="EXCLUIR"
                className="min-h-[44px] w-full rounded-chip border border-danger-border-strong bg-card px-3 py-2 text-sm font-mono text-danger-text-deep placeholder:text-ink-placeholder focus:outline-none focus:ring-2 focus:ring-danger-bright/20 focus:border-danger-bright"
              />
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="delete-account-password"
                className="flex items-center gap-1.5 text-xs font-semibold text-danger-text-strong"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Senha atual
              </label>
              <input
                ref={deletePasswordRef}
                id="delete-account-password"
                enterKeyHint="done"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => {
                  setDeletePassword(e.target.value);
                  if (deletePasswordError) setDeletePasswordError(null);
                }}
                onKeyDown={capsDelete.onKeyDown}
                onKeyUp={capsDelete.onKeyUp}
                onBlur={capsDelete.onBlur}
                placeholder="Sua senha atual"
                aria-invalid={deletePasswordError ? true : undefined}
                aria-describedby={joinDescribedBy(
                  deletePasswordError
                    ? 'delete-account-password-error'
                    : null,
                  capsDelete.describedById
                )}
                className={`min-h-[44px] w-full rounded-chip border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 ${
                  deletePasswordError
                    ? 'border-danger-border-bright focus:ring-danger-bright/20 focus:border-danger-bright'
                    : 'border-danger-border-strong focus:ring-danger-bright/20 focus:border-danger-bright'
                }`}
              />
              <CapsLockWarning
                id={capsDelete.warningId}
                active={capsDelete.capsLockOn}
              />
              {deletePasswordError && (
                <p
                  id="delete-account-password-error"
                  role="alert"
                  className="text-xs font-medium text-danger-text"
                >
                  {deletePasswordError}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="danger"
                type="button"
                disabled={
                  deletingAccount ||
                  deletePhrase.trim().toUpperCase() !== 'EXCLUIR'
                }
                onClick={handleDeleteAccount}
              >
                {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteAccount(false);
                  setDeletePhrase('');
                  setDeletePassword('');
                  setDeletePasswordError(null);
                }}
                className="min-h-[44px] text-xs text-danger-text px-2 py-1 cursor-pointer"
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
