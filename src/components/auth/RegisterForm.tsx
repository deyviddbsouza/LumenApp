import React from 'react';
import {
  EmailField,
  ErrorBanner,
  NameField,
  PasswordField,
  SubmitButton,
  TermsAcceptanceField,
} from './AuthFields';
import type { AuthFormState } from './useAuthForm';

export const RegisterForm: React.FC<{ form: AuthFormState }> = ({ form }) => (
  <form aria-busy={form.loading} onSubmit={form.handleRegisterSubmit} noValidate className="mt-6 space-y-4">
    <NameField form={form} />
    <EmailField form={form} />
    <PasswordField form={form} variant="new" enterKeyHint="next" />

    <TermsAcceptanceField form={form} />

    {form.serverError && <ErrorBanner message={form.serverError} />}

    <SubmitButton form={form} label="Criar conta" />
  </form>
);
