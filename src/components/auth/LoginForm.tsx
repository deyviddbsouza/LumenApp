import React from 'react';
import {
  EmailField,
  ErrorBanner,
  PasswordField,
  NoticeBanner,
  RememberMeRow,
  SubmitButton,
  SuccessBanner,
} from './AuthFields';
import type { AuthFormState } from './useAuthForm';

export const LoginForm: React.FC<{ form: AuthFormState }> = ({ form }) => (
  <form aria-busy={form.loading} onSubmit={form.handleLoginSubmit} noValidate className="mt-6 space-y-4">
    <EmailField form={form} autoComplete="username" />
    <PasswordField form={form} variant="current" />
    <RememberMeRow form={form} />

    {form.notice && <NoticeBanner message={form.notice} />}

    {form.registerDoneMessage && (
      <SuccessBanner message={form.registerDoneMessage} />
    )}

    {form.serverError && <ErrorBanner message={form.serverError} />}

    <SubmitButton form={form} label="Entrar" />
  </form>
);
