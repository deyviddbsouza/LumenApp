import React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  User,
} from 'lucide-react';
import { Button, IconButton } from '../ui/Button';
import {
  CapsLockWarning,
  joinDescribedBy,
  useCapsLockWarning,
} from '../ui/CapsLockWarning';
import { PasswordStrengthMeter } from '../ui/PasswordStrengthMeter';
import type { AuthFormState } from './useAuthForm';

/*
 * Peças visuais compartilhadas pelos quatro formulários de
 * autenticação: campo com ícone, erro de campo, banners, botão de
 * envio e link de voltar. Cada formulário monta só o que o modo
 * dele mostra — a aparência é a mesma de antes da separação.
 */

const inputClassName = (hasError: string | null) =>
  `w-full rounded-control border py-3 pl-11 pr-4 text-sm text-ink-deep outline-none transition-colors placeholder:text-ink-placeholder-soft focus:ring-2 ${
    hasError
      ? 'border-danger-border-strong bg-danger-tint focus:border-danger-border-bright focus:ring-danger-bright/10'
      : 'border-border-soft bg-card hover:border-border-strong-soft-hover focus:border-accent-border focus:ring-accent-ring-soft'
  }`;

const iconClassName = (hasError: string | null) =>
  `pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 ${
    hasError
      ? 'text-danger-text-bright'
      : 'text-ink-faint-soft group-focus-within:text-accent-text'
  }`;

/**
 * Erro de campo ligado ao input por aria-describedby (id estável
 * "<campo>-error") e anunciado com role="alert", mesmo padrão dos
 * campos de senha do Perfil/ConfirmDialog.
 */
export const FieldError: React.FC<{
  id: string;
  message: string | null;
}> = ({ id, message }) =>
  message ? (
    <p
      id={id}
      role="alert"
      className="mt-2 flex items-start gap-1.5 text-xs font-medium text-danger-text-bright"
    >
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  ) : null;

export const NameField: React.FC<{ form: AuthFormState }> = ({ form }) => (
  <div>
    <label
      htmlFor="auth-name"
      className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
    >
      Nome completo
    </label>
    <div className="group relative">
      <User className={iconClassName(form.showNameError)} aria-hidden="true" />
      <input
        id="auth-name"
        type="text"
        autoComplete="name"
        value={form.name}
        onChange={(e) => {
          form.setName(e.target.value);
          form.clearServerError();
        }}
        onBlur={form.handleNameBlur}
        placeholder="Ex: Maria Silva"
        aria-invalid={form.showNameError ? true : undefined}
        aria-describedby={
          form.showNameError ? 'auth-name-error' : undefined
        }
        className={inputClassName(form.showNameError)}
      />
    </div>
    <FieldError id="auth-name-error" message={form.showNameError} />
  </div>
);

interface EmailFieldProps {
  form: AuthFormState;
  /**
   * No login o e-mail é o identificador da conta: "username" é o
   * que gerenciadores de senha esperam ao lado de
   * current-password. Cadastro/esqueci usam "email".
   */
  autoComplete?: 'username' | 'email';
}

export const EmailField: React.FC<EmailFieldProps> = ({
  form,
  autoComplete = 'email',
}) => (
  <div>
    <label
      htmlFor="auth-email"
      className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
    >
      E-mail
    </label>
    <div className="group relative">
      <Mail className={iconClassName(form.showEmailError)} aria-hidden="true" />
      <input
        id="auth-email"
        type="email"
        inputMode="email"
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={form.email}
        onChange={(e) => {
          form.setEmail(e.target.value);
          form.clearServerError();
        }}
        onBlur={form.handleEmailBlur}
        placeholder="voce@exemplo.com"
        aria-invalid={form.showEmailError ? true : undefined}
        aria-describedby={
          form.showEmailError ? 'auth-email-error' : undefined
        }
        className={inputClassName(form.showEmailError)}
      />
    </div>
    <FieldError id="auth-email-error" message={form.showEmailError} />
  </div>
);

interface PasswordFieldProps {
  form: AuthFormState;
  /** 'current' no login; 'new' no cadastro/redefinição (regras visíveis). */
  variant: 'current' | 'new';
  label?: string;
}

export const PasswordField: React.FC<PasswordFieldProps> = ({
  form,
  variant,
  label = 'Senha',
}) => {
  const caps = useCapsLockWarning('auth-password');
  return (
  <div>
    <label
      htmlFor="auth-password"
      className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
    >
      {label}
    </label>
    <div className="group relative">
      <Lock className={iconClassName(form.showPasswordError)} aria-hidden="true" />
      <input
        id="auth-password"
        type={form.showPassword ? 'text' : 'password'}
        autoComplete={variant === 'new' ? 'new-password' : 'current-password'}
        value={form.password}
        onChange={(e) => {
          form.setPassword(e.target.value);
          form.clearServerError();
        }}
        onKeyDown={caps.onKeyDown}
        onKeyUp={caps.onKeyUp}
        onBlur={() => {
          caps.onBlur();
          form.handlePasswordBlur();
        }}
        placeholder={
          variant === 'new' ? 'Mínimo de 8 caracteres' : 'Digite sua senha'
        }
        aria-invalid={form.showPasswordError ? true : undefined}
        aria-describedby={joinDescribedBy(
          form.showPasswordError ? 'auth-password-error' : null,
          caps.describedById,
          variant === 'new' && form.password
            ? 'auth-password-strength'
            : null,
          variant === 'new' ? 'auth-password-rules' : null
        )}
        className={`${inputClassName(form.showPasswordError)} pr-12`}
      />
      <IconButton
        shape="rounded"
        type="button"
        onClick={() => form.setShowPassword((prev) => !prev)}
        aria-label={form.showPassword ? 'Ocultar senha' : 'Mostrar senha'}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-faint-soft hover:text-ink-secondary-hover"
      >
        {form.showPassword ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </IconButton>
    </div>
    <CapsLockWarning id={caps.warningId} active={caps.capsLockOn} />
    <FieldError id="auth-password-error" message={form.showPasswordError} />

    {variant === 'new' && (
      <PasswordStrengthMeter
        id="auth-password-strength"
        password={form.password}
        context={{ name: form.name, email: form.email }}
      />
    )}
    {variant === 'new' && <PasswordRules form={form} />}

  </div>
  );
};

const PasswordRules: React.FC<{ form: AuthFormState }> = ({ form }) => (
  <ul id="auth-password-rules" className="mt-3 space-y-1.5">
    {form.passwordRules.map((rule) => {
      const showFail = (form.touched.password || form.submitted) && !rule.met;
      return (
        <li
          key={rule.key}
          className={`flex items-center gap-2 text-xs ${
            rule.met
              ? 'text-success-text-bright'
              : showFail
                ? 'text-danger-text-bright'
                : 'text-ink-muted-soft'
          }`}
        >
          <span
            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
              rule.met
                ? 'border-success-bright/50 bg-success-tint'
                : showFail
                  ? 'border-danger-border-bright/60'
                  : 'border-border-strong-soft'
            }`}
          >
            {rule.met && <Check className="h-2 w-2" aria-hidden="true" />}
          </span>
          <span>{rule.label}</span>
        </li>
      );
    })}
  </ul>
);

/**
 * Linha do login: "Manter conectado" (marcado = 30 dias com
 * renovação deslizante; desmarcado = 12 horas) e o link de
 * recuperação. Alvos de toque ≥44px nos dois.
 */
export const RememberMeRow: React.FC<{ form: AuthFormState }> = ({ form }) => (
  <div className="-my-1 flex items-center justify-between gap-3">
    <label
      htmlFor="auth-remember-me"
      className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-secondary-soft"
    >
      <input
        id="auth-remember-me"
        type="checkbox"
        checked={form.rememberMe}
        onChange={(e) => form.setRememberMe(e.target.checked)}
        className="h-5 w-5 shrink-0 rounded border-border accent-accent-border"
      />
      Manter conectado
    </label>
    <button
      type="button"
      onClick={() => form.switchMode('forgot')}
      className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-ink-faint-soft transition-colors hover:text-accent-text-hover-soft"
    >
      Esqueci minha senha
    </button>
  </div>
);

export const ConfirmPasswordField: React.FC<{ form: AuthFormState }> = ({
  form,
}) => {
  const caps = useCapsLockWarning('auth-confirm-password');
  return (
  <div>
    <label
      htmlFor="auth-confirm-password"
      className="mb-2 block text-xs font-semibold text-ink-secondary-soft"
    >
      Confirmar nova senha
    </label>
    <div className="group relative">
      <Lock
        className={iconClassName(form.showConfirmPasswordError)}
        aria-hidden="true"
      />
      <input
        id="auth-confirm-password"
        type={form.showPassword ? 'text' : 'password'}
        autoComplete="new-password"
        value={form.confirmPassword}
        onChange={(e) => {
          form.setConfirmPassword(e.target.value);
          form.clearServerError();
        }}
        onKeyDown={caps.onKeyDown}
        onKeyUp={caps.onKeyUp}
        onBlur={caps.onBlur}
        placeholder="Repita a nova senha"
        aria-invalid={form.showConfirmPasswordError ? true : undefined}
        aria-describedby={joinDescribedBy(
          form.showConfirmPasswordError
            ? 'auth-confirm-password-error'
            : null,
          caps.describedById
        )}
        className={inputClassName(form.showConfirmPasswordError)}
      />
    </div>
    <CapsLockWarning id={caps.warningId} active={caps.capsLockOn} />
    <FieldError
      id="auth-confirm-password-error"
      message={form.showConfirmPasswordError}
    />
  </div>
  );
};

export const SuccessBanner: React.FC<{ message: string }> = ({ message }) => (
  <p
    role="status"
    className="flex items-start gap-2 rounded-control border border-success-border bg-success-tint px-4 py-3 text-xs font-medium text-success-text-strong"
  >
    <MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <span>{message}</span>
  </p>
);

export const ErrorBanner: React.FC<{ message: string }> = ({ message }) => (
  <p
    role="alert"
    className="flex items-start gap-2 rounded-control border border-danger-border bg-danger-tint px-4 py-3 text-xs font-medium text-danger-text"
  >
    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
    <span>{message}</span>
  </p>
);

export const SubmitButton: React.FC<{
  form: AuthFormState;
  label: string;
}> = ({ form, label }) => (
  <Button
    size="md"
    shape="control"
    type="submit"
    disabled={form.loading}
    className="flex w-full active:scale-[0.99]"
  >
    {form.loading ? (
      <>
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Processando...
      </>
    ) : (
      label
    )}
  </Button>
);

export const BackToLoginLink: React.FC<{
  form: AuthFormState;
  label: string;
  target: 'login' | 'forgot';
}> = ({ form, label, target }) => (
  <button
    type="button"
    onClick={() => form.switchMode(target)}
    className="flex w-full cursor-pointer items-center justify-center gap-1.5 text-xs font-semibold text-ink-faint-soft transition-colors hover:text-ink-max-hover"
  >
    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
    {label}
  </button>
);
