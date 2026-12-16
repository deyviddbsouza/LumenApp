import React from 'react';
import {
  Check,
  KeyRound,
} from 'lucide-react';
import type { ProfileForm } from './useProfileForm';

interface SegurancaSectionProps {
  form: ProfileForm;
}

export const SegurancaSection: React.FC<SegurancaSectionProps> = ({ form }) => {
  const {
    currentPassword,
    setCurrentPassword,
    newPassword,
    setNewPassword,
    showNewPassword,
    setShowNewPassword,
    passwordSubmitted,
    savingPassword,
    passwordFeedback,
    newPasswordValidation,
    newPasswordChecks,
    handleChangePassword,
  } = form;
  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-border-subtle">
        <div className="h-8 w-8 rounded-chip bg-ink-overlay-10 text-ink flex items-center justify-center shrink-0">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-ink">
            Segurança de Acesso
          </h3>
          <p className="text-xs text-ink-muted">
            Altere sua senha de acesso privado
          </p>
        </div>
      </div>

      <form onSubmit={handleChangePassword} noValidate className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="pwd-current"
              className="block text-xs font-semibold text-ink-strong mb-1"
            >
              Senha atual
            </label>
            <input
              id="pwd-current"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Sua senha atual"
                  autoComplete="current-password"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="pwd-new"
                className="block text-xs font-semibold text-ink-strong"
              >
                Nova senha (mín. 8)
              </label>
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="text-xs font-medium text-ink hover:underline cursor-pointer"
              >
                {showNewPassword ? 'Ocultar' : 'Mostrar'}
              </button>
            </div>
            <input
              id="pwd-new"
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mín. 8 caracteres fortes"
                  autoComplete="new-password"
              className={`w-full rounded-chip border px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 ${
                (passwordSubmitted || newPassword.length > 0) &&
                !newPasswordValidation.valid
                  ? 'border-expense-border-bright bg-expense-tint-soft focus:ring-expense-bright/20'
                  : 'border-border bg-surface-subtle focus:ring-ring-soft'
              }`}
            />
          </div>
        </div>

        {(newPassword.length > 0 || passwordSubmitted) && (
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-control border border-border-subtle bg-surface-subtle p-2.5 text-xs">
            {[
              { label: '8+ caracteres', ok: newPasswordChecks.minLength },
              { label: '1 maiúscula', ok: newPasswordChecks.hasUppercase },
              { label: '1 minúscula', ok: newPasswordChecks.hasLowercase },
              { label: '1 número', ok: newPasswordChecks.hasNumber },
              { label: '1 especial', ok: newPasswordChecks.hasSpecial },
            ].map((item) => (
              <li
                key={item.label}
                className={`flex items-center gap-1 font-medium ${
                  item.ok ? 'text-income-text' : 'text-expense-text'
                }`}
              >
                <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}

        {passwordFeedback && (
          <p
            className={`text-xs rounded-chip px-3 py-2 border ${
              passwordFeedback.type === 'ok'
                ? 'bg-income-tint border-income-border text-income-text'
                : 'bg-expense-tint border-expense-border text-expense-text'
            }`}
          >
            {passwordFeedback.text}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPassword}
            className="w-full sm:w-auto min-h-[40px] rounded-full bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-bold text-on-accent cursor-pointer"
          >
            {savingPassword ? 'Atualizando...' : 'Atualizar senha'}
          </button>
        </div>
      </form>
    </section>
  );
};
