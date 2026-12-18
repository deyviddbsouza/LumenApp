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
 * (link expirado), mostra só o erro e o caminho para pedir outro.
 */
export const ResetForm: React.FC<{ form: AuthFormState }> = ({ form }) => {
  const hasToken = Boolean(form.recoveryAccessToken);
  // Sem token (link expirado): nada de campo de senha ativo e
  // inútil — só o erro e o caminho para pedir outro link.
  if (!hasToken) {
    return (
      <div className="mt-6 space-y-4">
        {form.recoveryError && (
          <ErrorBanner message={form.recoveryError} />
        )}
        {form.serverError && <ErrorBanner message={form.serverError} />}
        <BackToLoginLink
          form={form}
          label="Solicitar um novo link"
          target="forgot"
        />
        <BackToLoginLink form={form} label="Voltar para entrar" target="login" />
      </div>
    );
  }
  return (
    <form aria-busy={form.loading} onSubmit={form.handleResetSubmit} noValidate className="mt-6 space-y-4">
      <PasswordField form={form} variant="new" label="Nova senha" enterKeyHint="next" />
      <ConfirmPasswordField form={form} />
      {form.serverError && <ErrorBanner message={form.serverError} />}
      <SubmitButton form={form} label="Redefinir senha" />
      <BackToLoginLink form={form} label="Voltar para entrar" target="login" />
    </form>
  );
};
