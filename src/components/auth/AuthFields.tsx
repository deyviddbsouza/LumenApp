import React, { useState } from 'react';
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
  X,
} from 'lucide-react';
import { Button, IconButton } from '../ui/Button';
import {
  CapsLockWarning,
  joinDescribedBy,
  useCapsLockWarning,
} from '../ui/CapsLockWarning';
import { PasswordStrengthMeter } from '../ui/PasswordStrengthMeter';
import { ModalPortal } from '../ModalPortal';
import { useModalA11y } from '../useModalA11y';
import { SobreDocContent, type SobreDoc } from '../SobreDocContent';
import type { AuthFormState } from './useAuthForm';
import { AUTH_FIELD_LIMITS } from '../../utils/authValidation';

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
        enterKeyHint="next"
        type="text"
        autoComplete="name"
        maxLength={AUTH_FIELD_LIMITS.name}
        disabled={form.loading}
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
  /** Login/cadastro: próximo é a senha. Esqueci: campo único, envia. */
  enterKeyHint?: 'next' | 'go';
}

export const EmailField: React.FC<EmailFieldProps> = ({
  form,
  autoComplete = 'email',
  enterKeyHint = 'next',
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
        enterKeyHint={enterKeyHint}
        type="email"
        inputMode="email"
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={AUTH_FIELD_LIMITS.email}
        disabled={form.loading}
        value={form.email}
        onChange={(e) => form.handleEmailChange(e.target.value)}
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
  /** Login: envia. Cadastro: próximo é o aceite; redefinir: confirmar. */
  enterKeyHint?: 'next' | 'go';
}

export const PasswordField: React.FC<PasswordFieldProps> = ({
  form,
  variant,
  label = 'Senha',
  enterKeyHint = 'go',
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
        enterKeyHint={enterKeyHint}
        type={form.showPassword ? 'text' : 'password'}
        autoComplete={variant === 'new' ? 'new-password' : 'current-password'}
        maxLength={
          variant === 'new' ? AUTH_FIELD_LIMITS.password : undefined
        }
        disabled={form.loading}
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
        disabled={form.loading}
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
  <div className="-my-1 flex flex-col items-start gap-0 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between min-[420px]:gap-3">
    <label
      htmlFor="auth-remember-me"
      className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-secondary-soft"
    >
      <input
        id="auth-remember-me"
        type="checkbox"
        checked={form.rememberMe}
        disabled={form.loading}
        onChange={(e) => form.setRememberMe(e.target.checked)}
        className="h-5 w-5 shrink-0 rounded border-border accent-accent-border"
      />
      Manter conectado
    </label>
    <button
      type="button"
      onClick={() => form.switchMode('forgot')}
      disabled={form.loading}
      className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-ink-faint-soft transition-colors hover:text-accent-text-hover-soft disabled:cursor-not-allowed disabled:opacity-60"
    >
      Esqueci minha senha
    </button>
  </div>
);

export const ConfirmPasswordField: React.FC<{ form: AuthFormState }> = ({
  form,
}) => {
  const caps = useCapsLockWarning('auth-confirm-password');
  const [showConfirm, setShowConfirm] = useState(false);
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
        enterKeyHint="done"
        type={showConfirm ? 'text' : 'password'}
        autoComplete="new-password"
        maxLength={AUTH_FIELD_LIMITS.password}
        disabled={form.loading}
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
        className={`${inputClassName(form.showConfirmPasswordError)} pr-12`}
      />
      <IconButton
        shape="rounded"
        type="button"
        onClick={() => setShowConfirm((prev) => !prev)}
        disabled={form.loading}
        aria-label={
          showConfirm ? 'Ocultar confirmação' : 'Mostrar confirmação'
        }
        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-faint-soft hover:text-ink-secondary-hover"
      >
        {showConfirm ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </IconButton>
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

export const NoticeBanner: React.FC<{ message: string }> = ({
  message,
}) => (
  <p
    role="status"
    className="flex items-start gap-2 rounded-control border border-accent-border-soft bg-accent-tint px-4 py-3 text-xs font-medium text-accent-text-strong"
  >
    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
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
        <span role="status">Processando...</span>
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
    disabled={form.loading}
    className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 text-xs font-semibold text-ink-faint-soft transition-colors hover:text-ink-max-hover disabled:cursor-not-allowed disabled:opacity-60"
  >
    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
    {label}
  </button>
);

/**
 * Folha de leitura de Termos/Privacidade dentro do cadastro: mesmo
 * texto da seção Sobre do Perfil (SobreDocContent, fonte única),
 * sem sair do fluxo nem perder o que já foi digitado. Fechar volta
 * o foco ao link; o aceite continua sendo o checkbox — ler não
 * marca nada sozinho.
 */
const TermsDocSheet: React.FC<{
  doc: SobreDoc | null;
  onClose: () => void;
}> = ({ doc, onClose }) => {
  const dialogRef = useModalA11y<HTMLDivElement>(doc !== null, onClose);
  if (!doc) return null;
  return (
    <ModalPortal>
      <div
        className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-terms-doc-title"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          ref={dialogRef}
          className="w-full min-w-0 max-w-lg animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden"
        >
          <div
            className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong"
            aria-hidden="true"
          />
          <div className="lumen-modal-header flex items-center justify-between">
            <h2
              id="auth-terms-doc-title"
              className="font-display text-base sm:text-lg font-bold text-ink"
            >
              {doc === 'termos' ? 'Termos de Uso' : 'Política de Privacidade'}
            </h2>
            <IconButton
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
          <div className="lumen-modal-scroll">
            <SobreDocContent doc={doc} />
            <Button
              size="md"
              shape="control"
              type="button"
              onClick={onClose}
              className="mt-5 flex w-full active:scale-[0.99]"
            >
              Entendi
            </Button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};

/**
 * Aceite explícito do cadastro: checkbox desmarcado por padrão,
 * links para os textos (folha de leitura) e erro ligado ao
 * checkbox por aria-describedby. A linha inteira é o alvo de
 * toque (≥44px) e o texto quebra em linhas, sem truncar em 320px.
 */
export const TermsAcceptanceField: React.FC<{ form: AuthFormState }> = ({
  form,
}) => {
  const [openDoc, setOpenDoc] = useState<SobreDoc | null>(null);
  const linkClassName =
    '-my-2.5 inline-block cursor-pointer px-1 py-2.5 font-semibold text-accent-text-strong underline underline-offset-2 transition-colors hover:text-accent-text-deep-hover disabled:cursor-not-allowed disabled:opacity-60';
  const openLink =
    (doc: SobreDoc) => (e: React.MouseEvent<HTMLButtonElement>) => {
      // Ler e aceitar são ações separadas: o clique no link abre a
      // folha e não marca o checkbox.
      e.preventDefault();
      e.stopPropagation();
      setOpenDoc(doc);
    };
  return (
    <div>
      <div className="flex items-start gap-2.5">
        <label
          htmlFor="auth-terms"
          className="-my-2 flex min-h-11 min-w-11 shrink-0 cursor-pointer items-start justify-center py-2"
        >
          <input
            id="auth-terms"
            type="checkbox"
            checked={form.acceptedTerms}
            disabled={form.loading}
            onChange={(e) => {
              form.setAcceptedTerms(e.target.checked);
              form.clearServerError();
            }}
            aria-label="Li e aceito os Termos de Uso e a Política de Privacidade"
            aria-invalid={form.showTermsError ? true : undefined}
            aria-describedby={
              form.showTermsError ? 'auth-terms-error' : undefined
            }
            className="h-5 w-5 shrink-0 cursor-pointer rounded border-border accent-accent-border"
          />
        </label>
        {/* Os links ficam fora do <label> de propósito: botão dentro
            de label some da árvore de acessibilidade. O texto NÃO
            alterna o aceite: errar o toque no link não pode marcar
            o checkbox — aceitar é só no quadradinho (44px). */}
        <p className="-ml-2.5 py-0.5 text-sm leading-relaxed text-ink-secondary-soft">
          Li e aceito os{' '}
          <button type="button" onClick={openLink('termos')} disabled={form.loading} className={linkClassName}>
            Termos de Uso
          </button>{' '}
          e a{' '}
          <button
            type="button"
            onClick={openLink('privacidade')}
            disabled={form.loading}
            className={linkClassName}
          >
            Política de Privacidade
          </button>
          .
        </p>
      </div>
      <FieldError id="auth-terms-error" message={form.showTermsError} />
      <TermsDocSheet doc={openDoc} onClose={() => setOpenDoc(null)} />
    </div>
  );
};
