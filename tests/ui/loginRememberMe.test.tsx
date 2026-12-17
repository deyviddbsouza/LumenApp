/**
 * Interface: "Manter conectado" no login — marcado por padrão
 * (sessão longa de quem já usa o app no próprio aparelho) e o
 * valor escolhido viaja no corpo do login; desmarcado pede a
 * sessão curta ao servidor.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function openLoginForm() {
  const user = userEvent.setup({ delay: null });
  await user.click(screen.getByRole('button', { name: 'Já sou cadastrado' }));
  await user.click(screen.getByRole('button', { name: 'Continuar com E-mail' }));
  return user;
}

describe('Manter conectado (interface)', () => {
  test('marcado por padrão e enviado como rememberMe=true', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    globalThis.fetch = mock(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          url: String(input),
          body: JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >,
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { id: 'usr_1', name: 'Maria Silva', email: 'maria@exemplo.com' },
          }),
        } as Response;
      }
    ) as typeof fetch;

    const onAuthenticated = mock(() => {});
    render(<AuthScreen onAuthenticated={onAuthenticated} />);
    const user = await openLoginForm();

    const checkbox = screen.getByLabelText(
      'Manter conectado'
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    // "Esqueci minha senha" continua na mesma linha.
    expect(
      screen.getByRole('button', { name: 'Esqueci minha senha' })
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'maria@exemplo.com' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'SenhaForte1!' },
    });
    const submit = screen
      .getAllByRole('button', { name: 'Entrar' })
      .find((b) => (b as HTMLButtonElement).type === 'submit');
    if (!submit) throw new Error('botão de enviar não encontrado');
    await user.click(submit);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe('/api/auth/login');
    expect(calls[0]?.body.rememberMe).toBe(true);
    expect(onAuthenticated).toHaveBeenCalled();
  });

  test('desmarcado envia rememberMe=false', async () => {
    const calls: Array<{ body: Record<string, unknown> }> = [];
    globalThis.fetch = mock(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({
          body: JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >,
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: { id: 'usr_1', name: 'Maria Silva', email: 'maria@exemplo.com' },
          }),
        } as Response;
      }
    ) as typeof fetch;

    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = await openLoginForm();

    const checkbox = screen.getByLabelText(
      'Manter conectado'
    ) as HTMLInputElement;
    await user.click(checkbox);
    expect(checkbox.checked).toBe(false);

    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'maria@exemplo.com' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'SenhaForte1!' },
    });
    const submit = screen
      .getAllByRole('button', { name: 'Entrar' })
      .find((b) => (b as HTMLButtonElement).type === 'submit');
    if (!submit) throw new Error('botão de enviar não encontrado');
    await user.click(submit);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body.rememberMe).toBe(false);
  });
});
