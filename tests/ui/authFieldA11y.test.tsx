/**
 * Interface: acessibilidade dos campos de auth — erro ligado ao
 * input por aria-describedby (+ aria-invalid, role="alert" no
 * erro), autoComplete certo por modo (login usa "username") e
 * e-mail sem capitalização/correção automática, com teclado de
 * e-mail no celular.
 */
import { describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';

function submitButton(name: string): HTMLButtonElement {
  const submit = screen
    .getAllByRole('button', { name })
    .find((b) => (b as HTMLButtonElement).type === 'submit');
  if (!submit) throw new Error(`botão de enviar "${name}" não encontrado`);
  return submit as HTMLButtonElement;
}

/** Erro visível, anunciado e apontado pelo aria-describedby do input. */
function expectFieldError(input: HTMLElement, errorId: string) {
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(
    errorId
  );
  const error = document.getElementById(errorId);
  expect(error).toBeTruthy();
  expect(error?.getAttribute('role')).toBe('alert');
  expect(error?.textContent?.trim().length).toBeGreaterThan(0);
}

function expectEmailAttrs(input: HTMLElement, autoComplete: string) {
  expect(input.getAttribute('type')).toBe('email');
  expect(input.getAttribute('inputmode')).toBe('email');
  expect(input.getAttribute('autocomplete')).toBe(autoComplete);
  expect(input.getAttribute('autocapitalize')).toBe('none');
  expect(input.getAttribute('autocorrect')).toBe('off');
  expect(input.getAttribute('spellcheck')).toBe('false');
}

async function openLoginForm() {
  const user = userEvent.setup({ delay: null });
  await user.click(screen.getByRole('button', { name: 'Já sou cadastrado' }));
  await user.click(screen.getByRole('button', { name: 'Continuar com E-mail' }));
  return user;
}

describe('Acessibilidade dos campos de auth (interface)', () => {
  test('login: username/current-password e erros ligados aos inputs', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = await openLoginForm();

    const email = screen.getByLabelText('E-mail');
    const password = screen.getByLabelText('Senha');
    expectEmailAttrs(email, 'username');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    // Sem erro, nada de aria-describedby/aria-invalid pendurado.
    expect(email.getAttribute('aria-describedby')).toBeNull();
    expect(email.getAttribute('aria-invalid')).toBeNull();

    await user.click(submitButton('Entrar'));

    expectFieldError(email, 'auth-email-error');
    expectFieldError(password, 'auth-password-error');
    expect(document.getElementById('auth-email-error')?.textContent).toContain(
      'Informe seu e-mail.'
    );
    expect(
      document.getElementById('auth-password-error')?.textContent
    ).toContain('Informe sua senha.');
  });

  test('cadastro: name/email/new-password, regras descritas e erros ligados', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    const name = screen.getByLabelText('Nome completo');
    const email = screen.getByLabelText('E-mail');
    const password = screen.getByLabelText('Senha');
    expect(name.getAttribute('autocomplete')).toBe('name');
    expectEmailAttrs(email, 'email');
    expect(password.getAttribute('autocomplete')).toBe('new-password');
    // As regras de senha descrevem o campo desde o início.
    expect(password.getAttribute('aria-describedby')).toBe(
      'auth-password-rules'
    );
    expect(document.getElementById('auth-password-rules')).toBeTruthy();

    await user.click(submitButton('Criar conta'));

    expectFieldError(name, 'auth-name-error');
    expectFieldError(email, 'auth-email-error');
    expectFieldError(password, 'auth-password-error');
    // Com erro, describedby junta erro + regras.
    expect(password.getAttribute('aria-describedby')).toBe(
      'auth-password-error auth-password-rules'
    );
  });

  test('esqueci: e-mail com autocomplete email e erro ligado', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = await openLoginForm();
    await user.click(
      screen.getByRole('button', { name: 'Esqueci minha senha' })
    );

    const email = screen.getByLabelText('E-mail');
    expectEmailAttrs(email, 'email');

    fireEvent.change(email, { target: { value: 'nao-e-email' } });
    await user.click(submitButton('Enviar link de redefinição'));

    expectFieldError(email, 'auth-email-error');
  });

  test('redefinir: new-password nos dois campos e confirmação ligada ao erro', async () => {
    render(
      <AuthScreen
        onAuthenticated={mock(() => {})}
        recoveryAccessToken="token-de-teste"
      />
    );
    const user = userEvent.setup({ delay: null });

    const password = screen.getByLabelText('Nova senha');
    const confirm = screen.getByLabelText('Confirmar nova senha');
    expect(password.getAttribute('autocomplete')).toBe('new-password');
    expect(confirm.getAttribute('autocomplete')).toBe('new-password');
    expect(password.getAttribute('aria-describedby')).toBe(
      'auth-password-rules'
    );

    fireEvent.change(password, { target: { value: 'SenhaForte1!' } });
    fireEvent.change(confirm, { target: { value: 'OutraSenha1!' } });
    await user.click(submitButton('Redefinir senha'));

    expectFieldError(confirm, 'auth-confirm-password-error');
    expect(
      document.getElementById('auth-confirm-password-error')?.textContent
    ).toContain('As senhas não conferem.');
  });
});
