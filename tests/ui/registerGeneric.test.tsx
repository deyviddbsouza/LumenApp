/**
 * Interface: cadastro anti-enumeração — a resposta genérica do
 * servidor é mostrada e a tela vai para o login com o e-mail
 * preenchido (entrar ou recuperar a senha), sem autenticar direto.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';

const GENERIC_MESSAGE =
  'Se o e-mail estiver disponível, sua conta foi criada. Entre com o e-mail e a senha que você cadastrou; se você já tinha uma conta, entre normalmente ou recupere a senha.';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Cadastro genérico (interface)', () => {
  test('mostra a mensagem genérica e leva ao login com e-mail preenchido', async () => {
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
          json: async () => ({ ok: true, message: GENERIC_MESSAGE }),
        } as Response;
      }
    ) as typeof fetch;

    const onAuthenticated = mock(() => {});
    render(<AuthScreen onAuthenticated={onAuthenticated} />);
    const user = userEvent.setup({ delay: null });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));

    fireEvent.change(screen.getByLabelText('Nome completo'), {
      target: { value: 'Maria Silva' },
    });
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'maria@exemplo.com' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'SenhaForte1!' },
    });
    await user.click(
      screen.getByRole('checkbox', { name: /Li e aceito os Termos de Uso/ })
    );
    const submit = screen
      .getAllByRole('button', { name: 'Criar conta' })
      .find((b) => (b as HTMLButtonElement).type === 'submit');
    if (!submit) throw new Error('botão de enviar não encontrado');
    await user.click(submit);

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Se o e-mail estiver disponível');
    expect(status.textContent).toContain('recupere a senha');

    // Cai no login: e-mail preenchido, senha limpa, sem autenticar.
    expect(
      screen.getByRole('heading', { name: 'Bem-vindo de volta' })
    ).toBeTruthy();
    expect(
      (screen.getByLabelText('E-mail') as HTMLInputElement).value
    ).toBe('maria@exemplo.com');
    expect((screen.getByLabelText('Senha') as HTMLInputElement).value).toBe(
      ''
    );
    expect(
      screen
        .getAllByRole('button', { name: 'Entrar' })
        .some((b) => (b as HTMLButtonElement).type === 'submit')
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Esqueci minha senha' })
    ).toBeTruthy();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe('/api/auth/register');
    expect(onAuthenticated).not.toHaveBeenCalled();
  });
});
