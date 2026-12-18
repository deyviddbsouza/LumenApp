import React from 'react';
import {
  BackToLoginLink,
  EmailField,
  ErrorBanner,
  SubmitButton,
  SuccessBanner,
} from './AuthFields';
import type { AuthFormState } from './useAuthForm';

export const ForgotForm: React.FC<{ form: AuthFormState }> = ({ form }) => (
  <form aria-busy={form.loading} onSubmit={form.handleForgotSubmit} noValidate className="mt-6 space-y-4">
    <EmailField form={form} enterKeyHint="go" />

    {form.forgotSentMessage && <SuccessBanner message={form.forgotSentMessage} />}

    {form.serverError && <ErrorBanner message={form.serverError} />}

    <SubmitButton form={form} label="Enviar link de redefinição" />

    <BackToLoginLink form={form} label="Voltar para entrar" target="login" />
  </form>
);
