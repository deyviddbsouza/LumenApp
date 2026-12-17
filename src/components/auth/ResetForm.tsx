import React from 'react';
import {
  BackToLoginLink,
  ConfirmPasswordField,
  ErrorBanner,
  PasswordField,
  SubmitButton,
} from './AuthFields';
import type { AuthFormState } from './useAuthForm';

/**
 * Redefinir senha a partir do link do e-mail. Sem token válido
 * (link expirado), mostra o erro e o caminho para pedir outro —
 * sem botão de envio, como antes.
 */
export const ResetForm: React.FC<{ form: AuthFormState }> = ({ form }) => {
  const hasToken = Boolean(form.recoveryAccessToken);
  return (
    <form onSubmit={form.handleResetSubmit} noValidate className="mt-6 space-y-4">
      <PasswordField form={form} variant="new" label="Nova senha" enterKeyHint="next" />

      {hasToken && <ConfirmPasswordField form={form} />}

      {!hasToken && form.recoveryError && (
        <ErrorBanner message={form.recoveryError} />
      )}

      {form.serverError && <ErrorBanner message={form.serverError} />}

      {hasToken && <SubmitButton form={form} label="Redefinir senha" />}

      <BackToLoginLink
        form={form}
        label={hasToken ? 'Voltar para entrar' : 'Solicitar um novo link'}
        target={hasToken ? 'login' : 'forgot'}
      />
    </form>
  );
};
