/**
 * Interface: aceite de Termos/Privacidade no cadastro — checkbox
 * desmarcado por padrão bloqueia o envio com erro ligado a ele,
 * os links abrem os textos do Sobre em folha (sem marcar o
 * checkbox) e, com aceite, o cadastro envia acceptedTerms.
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

describe('Cadastro com aceite de Termos/Privacidade (interface)', () => {
  test('sem aceite não envia; links abrem os textos; com aceite cadastra', async () => {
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

    render(<AuthScreen onAuthenticated={mock(() => {})} />);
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

    const checkbox = screen.getByRole('checkbox', {
      name: /Li e aceito os Termos de Uso e a Política de Privacidade/,
    }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);

    // Link dos Termos abre a folha com o texto do Sobre e NÃO
    // marca o checkbox (ler e aceitar são ações separadas).
    await user.click(screen.getByRole('button', { name: 'Termos de Uso' }));
    const termsDialog = await screen.findByRole('dialog');
    expect(termsDialog.textContent).toContain('Termos de Uso');
    expect(termsDialog.textContent).toContain(
      'ferramenta pessoal e atualmente gratuita de organização financeira'
    );
    expect(checkbox.checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Entendi' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).toBeNull()
    );

    // Link da Privacidade, idem.
    await user.click(
      screen.getByRole('button', { name: 'Política de Privacidade' })
    );
    const privacyDialog = await screen.findByRole('dialog');
    expect(privacyDialog.textContent).toContain('Política de Privacidade');
    expect(privacyDialog.textContent).toContain(
      'Não vendemos seus dados'
    );
    expect(checkbox.checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).toBeNull()
    );

    // Enviar sem aceitar: erro ligado ao checkbox, nada vai à rede.
    const submit = screen
      .getAllByRole('button', { name: 'Criar conta' })
      .find((b) => (b as HTMLButtonElement).type === 'submit');
    if (!submit) throw new Error('botão de enviar não encontrado');
    await user.click(submit);

    const error = await screen.findByText(
      'Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.'
    );
    const alert = error.closest('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(checkbox.getAttribute('aria-invalid')).toBe('true');
    expect(checkbox.getAttribute('aria-describedby')).toBe(alert?.id);
    expect(calls).toHaveLength(0);

    // Aceitando, o erro some e o cadastro envia acceptedTerms.
    await user.click(checkbox);
    expect(checkbox.checked).toBe(true);
    await user.click(submit);

    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Se o e-mail estiver disponível');
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe('/api/auth/register');
    expect(calls[0]?.body.acceptedTerms).toBe(true);
  });
});
