import { Button } from '../../ui/Button';
import { UnsavedIndicator } from '../../ui/UnsavedChanges';
import {
  CapsLockWarning,
  joinDescribedBy,
  useCapsLockWarning,
} from '../../ui/CapsLockWarning';
import React from 'react';
import {
  Check,
  KeyRound,
  LogOut,
  MonitorSmartphone,
} from 'lucide-react';
import { PasswordStrengthMeter } from '../../ui/PasswordStrengthMeter';
import type { ProfileForm } from './useProfileForm';

interface SegurancaSectionProps {
  form: ProfileForm;
}

export const SegurancaSection: React.FC<SegurancaSectionProps> = ({ form }) => {
  const {
    name,
    email,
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
    confirmLogoutAll,
    setConfirmLogoutAll,
    logoutAllPassword,
    setLogoutAllPassword,
    logoutAllError,
    setLogoutAllError,
    logoutAllPasswordRef,
    loggingOutAll,
    handleLogoutAll,
  } = form;
  const capsCurrent = useCapsLockWarning('pwd-current');
  const capsNew = useCapsLockWarning('pwd-new');
  const capsLogoutAll = useCapsLockWarning('logout-all-password');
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
              enterKeyHint="next"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              onKeyDown={capsCurrent.onKeyDown}
              onKeyUp={capsCurrent.onKeyUp}
              onBlur={capsCurrent.onBlur}
              placeholder="Sua senha atual"
                  autoComplete="current-password"
              aria-describedby={capsCurrent.describedById}
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-ring-soft"
            />
            <CapsLockWarning
              id={capsCurrent.warningId}
              active={capsCurrent.capsLockOn}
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
              enterKeyHint="done"
              type={showNewPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              onKeyDown={capsNew.onKeyDown}
              onKeyUp={capsNew.onKeyUp}
              onBlur={capsNew.onBlur}
              placeholder="Mín. 8 caracteres fortes"
                  autoComplete="new-password"
              aria-invalid={
                (passwordSubmitted || newPassword.length > 0) &&
                !newPasswordValidation.valid
                  ? true
                  : undefined
              }
              aria-describedby={joinDescribedBy(
                capsNew.describedById,
                newPassword.length > 0 ? 'pwd-new-strength' : null,
                newPassword.length > 0 || passwordSubmitted
                  ? 'pwd-new-rules'
                  : null
              )}
              className={`w-full rounded-chip border px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 ${
                (passwordSubmitted || newPassword.length > 0) &&
                !newPasswordValidation.valid
                  ? 'border-danger-border-bright bg-danger-tint-soft focus:ring-danger-bright/20'
                  : 'border-border bg-surface-subtle focus:ring-ring-soft'
              }`}
            />
            <CapsLockWarning id={capsNew.warningId} active={capsNew.capsLockOn} />
            <PasswordStrengthMeter
              id="pwd-new-strength"
              password={newPassword}
              context={{ name, email }}
            />
          </div>
        </div>

        {(newPassword.length > 0 || passwordSubmitted) && (
          <ul
            id="pwd-new-rules"
            className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-control border border-border-subtle bg-surface-subtle p-2.5 text-xs"
          >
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
                  item.ok ? 'text-success-text' : 'text-danger-text'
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
            role={passwordFeedback.type === 'ok' ? 'status' : 'alert'}
            className={`text-xs rounded-chip px-3 py-2 border ${
              passwordFeedback.type === 'ok'
                ? 'bg-success-tint border-success-border text-success-text'
                : 'bg-danger-tint border-danger-border text-danger-text'
            }`}
          >
            {passwordFeedback.text}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3">
          <UnsavedIndicator
            show={currentPassword !== '' || newPassword !== ''}
            className="mr-auto"
          />
          <Button
            type="submit"
            disabled={savingPassword}
            className="w-full sm:w-auto"
          >
            {savingPassword ? 'Atualizando...' : 'Atualizar senha'}
          </Button>
        </div>
      </form>

      {/* Sessões: derruba todos os aparelhos de uma vez (inclusive
          este), com reautenticação pela senha atual. */}
      <div className="pt-4 border-t border-border-subtle space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-chip bg-ink-overlay-10 text-ink flex items-center justify-center shrink-0">
            <MonitorSmartphone className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h4 className="font-display text-sm font-bold text-ink">
              Sessões ativas
            </h4>
            <p className="text-xs text-ink-muted">
              Encerre o acesso em todos os aparelhos conectados
            </p>
          </div>
        </div>

        {!confirmLogoutAll ? (
          <Button
            type="button"
            variant="dangerOutline"
            onClick={() => setConfirmLogoutAll(true)}
            className="w-full sm:w-auto"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sair de todos os aparelhos
          </Button>
        ) : (
          <div className="rounded-control border border-danger-border bg-danger-tint p-3.5 space-y-3">
            <p className="text-xs leading-relaxed text-danger-text-strong font-medium">
              Isso encerra sua sessão em <strong>todos</strong> os
              aparelhos, <strong>inclusive neste</strong>. Você vai
              precisar entrar de novo com e-mail e senha. Informe sua
              senha atual para confirmar:
            </p>
            <div className="space-y-1.5">
              <label
                htmlFor="logout-all-password"
                className="flex items-center gap-1.5 text-xs font-semibold text-danger-text-strong"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Senha atual
              </label>
              <input
                ref={logoutAllPasswordRef}
                id="logout-all-password"
                enterKeyHint="done"
                type="password"
                autoComplete="current-password"
                value={logoutAllPassword}
                onChange={(e) => {
                  setLogoutAllPassword(e.target.value);
                  if (logoutAllError) setLogoutAllError(null);
                }}
                onKeyDown={(e) => {
                  capsLogoutAll.onKeyDown(e);
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleLogoutAll();
                  }
                }}
                onKeyUp={capsLogoutAll.onKeyUp}
                onBlur={capsLogoutAll.onBlur}
                placeholder="Sua senha atual"
                aria-invalid={logoutAllError ? true : undefined}
                aria-describedby={joinDescribedBy(
                  logoutAllError ? 'logout-all-password-error' : null,
                  capsLogoutAll.describedById
                )}
                className={`min-h-[44px] w-full rounded-chip border bg-card px-3 py-2 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:ring-2 ${
                  logoutAllError
                    ? 'border-danger-border-bright focus:ring-danger-bright/20 focus:border-danger-bright'
                    : 'border-danger-border-strong focus:ring-danger-bright/20 focus:border-danger-bright'
                }`}
              />
              <CapsLockWarning
                id={capsLogoutAll.warningId}
                active={capsLogoutAll.capsLockOn}
              />
              {logoutAllError && (
                <p
                  id="logout-all-password-error"
                  role="alert"
                  className="text-xs font-medium text-danger-text"
                >
                  {logoutAllError}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="danger"
                disabled={loggingOutAll}
                onClick={() => void handleLogoutAll()}
              >
                {loggingOutAll
                  ? 'Encerrando sessões...'
                  : 'Sair de todos os aparelhos'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={loggingOutAll}
                onClick={() => {
                  setConfirmLogoutAll(false);
                  setLogoutAllPassword('');
                  setLogoutAllError(null);
                }}
              >
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
