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
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div className="flex items-center gap-2.5 pb-3 border-b border-[#F1F5F9]">
        <div className="h-8 w-8 rounded-lg bg-[#0F172A]/10 text-[#0F172A] flex items-center justify-center shrink-0">
          <KeyRound className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Segurança de Acesso
          </h3>
          <p className="text-xs text-[#475569]">
            Altere sua senha de acesso privado
          </p>
        </div>
      </div>

      <form onSubmit={handleChangePassword} noValidate className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="pwd-current"
              className="block text-xs font-semibold text-[#1E293B] mb-1"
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
              className="w-full rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0F172A]/30"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="pwd-new"
                className="block text-xs font-semibold text-[#1E293B]"
              >
                Nova senha (mín. 8)
              </label>
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="text-xs font-medium text-[#0F172A] hover:underline cursor-pointer"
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
              className={`w-full rounded-lg border px-3 py-2 text-xs text-[#0F172A] focus:outline-none focus:ring-2 ${
                (passwordSubmitted || newPassword.length > 0) &&
                !newPasswordValidation.valid
                  ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] focus:ring-[#0F172A]/30'
              }`}
            />
          </div>
        </div>

        {(newPassword.length > 0 || passwordSubmitted) && (
          <ul className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-2.5 text-xs">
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
                  item.ok ? 'text-emerald-700' : 'text-rose-700'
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
            className={`text-xs rounded-lg px-3 py-2 border ${
              passwordFeedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {passwordFeedback.text}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPassword}
            className="w-full sm:w-auto min-h-[40px] rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer"
          >
            {savingPassword ? 'Atualizando...' : 'Atualizar senha'}
          </button>
        </div>
      </form>
    </section>
  );
};
