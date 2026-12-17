/**
 * Interface: lembrar o último caminho — a flag "já entrou aqui"
 * (localStorage) faz quem volta deslogado abrir direto no
 * formulário de login, pulando o carrossel de boas-vindas. O
 * carrossel é para quem nunca viu o app, com link discreto de
 * volta a ele a partir do formulário.
 */
import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';
import {
  HAS_ENTERED_KEY,
  hasEnteredBefore,
  markHasEntered,
} from '../../src/utils/returningUser';

const originalFetch = globalThis.fetch;

beforeEach(() => {
  window.localStorage.removeItem(HAS_ENTERED_KEY);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  window.localStorage.removeItem(HAS_ENTERED_KEY);
});

function expectCarousel() {
  expect(
    screen.getByRole('button', { name: 'Já sou cadastrado' })
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cadastrar' })).toBeTruthy();
  expect(screen.queryByLabelText('E-mail')).toBeNull();
}

function expectLoginForm() {
  expect(
    screen.getByRole('heading', { name: 'Bem-vindo de volta' })
  ).toBeTruthy();
  expect(screen.getByLabelText('E-mail')).toBeTruthy();
  expect(screen.getByLabelText('Senha')).toBeTruthy();
  // Sem carrossel e sem o passo intermediário "Bem-vindo de volta!".
  expect(screen.queryByRole('button', { name: 'Já sou cadastrado' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Continuar com E-mail' })
  ).toBeNull();
}

describe('Flag "já entrou aqui" (unidade)', () => {
  test('ausente ou corrompida conta como nunca entrou; "1" conta como voltou', () => {
    expect(hasEnteredBefore()).toBe(false);
    window.localStorage.setItem(HAS_ENTERED_KEY, 'sim');
    expect(hasEnteredBefore()).toBe(false);
    markHasEntered();
    expect(window.localStorage.getItem(HAS_ENTERED_KEY)).toBe('1');
    expect(hasEnteredBefore()).toBe(true);
  });

  test('armazenamento que lança não quebra leitura nem gravação', () => {
    const broken = {
      getItem: () => {
        throw new Error('negado');
      },
      setItem: () => {
        throw new Error('negado');
      },
    };
    expect(hasEnteredBefore(broken)).toBe(false);
    expect(() => markHasEntered(broken)).not.toThrow();
    expect(hasEnteredBefore(null)).toBe(false);
    expect(() => markHasEntered(null)).not.toThrow();
  });
});

describe('Entrada de quem volta (interface)', () => {
  test('quem nunca viu o app vê o carrossel', () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    expectCarousel();
  });

  test('quem já entrou abre direto no formulário de login', () => {
    markHasEntered();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    expectLoginForm();
  });

  test('sair do carrossel grava a flag e a próxima abertura vai direto ao login', async () => {
    const first = render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });

    await user.click(screen.getByRole('button', { name: 'Já sou cadastrado' }));
    expect(window.localStorage.getItem(HAS_ENTERED_KEY)).toBe('1');
    // Sem passo intermediário: cai direto no formulário de login.
    expectLoginForm();

    // Fecha e reabre (ou sai da conta): direto no formulário.
    first.unmount();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    expectLoginForm();
    // A flag continua lá — logout/reabertura não apaga.
    expect(window.localStorage.getItem(HAS_ENTERED_KEY)).toBe('1');
  });

  test('clicar em Cadastrar no carrossel também grava a flag', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }));
    expect(window.localStorage.getItem(HAS_ENTERED_KEY)).toBe('1');
    expect(
      screen.getByRole('heading', { name: 'Crie sua conta' })
    ).toBeTruthy();
  });

  test('link discreto no login volta ao carrossel sem prender ninguém', async () => {
    markHasEntered();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    expectLoginForm();
    const user = userEvent.setup({ delay: null });

    await user.click(
      screen.getByRole('button', { name: 'Ver apresentação do Lumen' })
    );
    expectCarousel();

    // E do carrossel dá para voltar direto ao formulário.
    await user.click(screen.getByRole('button', { name: 'Já sou cadastrado' }));
    expectLoginForm();
  });

  test('seta de voltar do login retorna à apresentação', async () => {
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });

    await user.click(screen.getByRole('button', { name: 'Já sou cadastrado' }));
    expectLoginForm();

    await user.click(
      screen.getByRole('button', { name: 'Voltar para as boas-vindas' })
    );
    expectCarousel();
  });

  test('login com sucesso grava a flag mesmo se ela não existia', async () => {
    globalThis.fetch = mock(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({
            user: { id: 'usr_1', name: 'Maria Silva', email: 'maria@exemplo.com' },
          }),
        }) as Response
    ) as typeof fetch;

    // Abre com a flag só para chegar ao formulário, depois apaga:
    // quem grava aqui é o login concluído, não a navegação.
    markHasEntered();
    const onAuthenticated = mock(() => {});
    render(<AuthScreen onAuthenticated={onAuthenticated} />);
    window.localStorage.removeItem(HAS_ENTERED_KEY);

    const user = userEvent.setup({ delay: null });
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

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalled());
    expect(window.localStorage.getItem(HAS_ENTERED_KEY)).toBe('1');
  });

  test('link de recuperação continua abrindo direto no formulário', () => {
    render(
      <AuthScreen
        onAuthenticated={mock(() => {})}
        recoveryAccessToken="token-de-teste"
      />
    );
    expect(
      screen.getByRole('heading', { name: 'Definir nova senha' })
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Já sou cadastrado' })).toBeNull();
    // Sem link para a apresentação no meio da redefinição.
    expect(
      screen.queryByRole('button', { name: 'Ver apresentação do Lumen' })
    ).toBeNull();
  });
});
