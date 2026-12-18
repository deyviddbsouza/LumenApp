/**
 * Interface: revisão da tela de login (2026-12-18) — bug do link
 * expirado prendendo no AuthScreen, alvos de 44px, foco nas trocas
 * de modo, reset sem token sem campo inútil, mensagem de sucesso
 * velha ao editar e-mail, retorno com e-mail pré-preenchido e
 * aviso persistente, aceite que não marca ao errar o link e
 * carrossel com pausa sem aria-live.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthScreen } from '../../src/components/AuthScreen';
import { useAuth } from '../../src/hooks/useAuth';
import { SESSION_EXPIRED_EVENT } from '../../src/data/apiClient';
import { HAS_ENTERED_KEY } from '../../src/utils/returningUser';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  window.history.replaceState(null, '', '/');
});

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
  } as Response;
}

function openLoginDirect() {
  window.localStorage.setItem(HAS_ENTERED_KEY, '1');
}

describe('bug: link expirado não prende no login', () => {
  test('login correto limpa o recovery pendente', async () => {
    window.history.replaceState(
      null,
      '',
      '/#error=access_denied&error_code=otp_expired&type=recovery'
    );
    const hook = renderHook(() =>
      useAuth({
        refreshData: async () => {},
        showToast: () => {},
        resetData: () => {},
        resetUi: () => {},
        onAuthenticatedUi: () => {},
      })
    );
    expect(hook.result.current.recovery?.kind).toBe('error');
    await act(async () => {
      await hook.result.current.handleAuthenticated({
        id: 'usr_1',
        name: 'Maria Silva',
        email: 'maria@exemplo.com',
        avatarColor: '#0F172A',
        customFields: [],
        createdAt: '2026-12-18T00:00:00.000Z',
      });
    });
    expect(hook.result.current.recovery).toBeNull();
    expect(hook.result.current.user?.email).toBe('maria@exemplo.com');
  });
});

describe('retorno ao login com e-mail e aviso', () => {
  test('sessão expirada pré-preenche e-mail e deixa aviso', async () => {
    globalThis.fetch = mock(async () =>
      jsonResponse({
        user: { id: 'usr_1', name: 'Maria Silva', email: 'maria@exemplo.com' },
      })
    ) as typeof fetch;
    const hook = renderHook(() =>
      useAuth({
        refreshData: async () => {},
        showToast: () => {},
        resetData: () => {},
        resetUi: () => {},
        onAuthenticatedUi: () => {},
      })
    );
    await waitFor(() =>
      expect(hook.result.current.user?.email).toBe('maria@exemplo.com')
    );
    act(() => {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    });
    expect(hook.result.current.user).toBeNull();
    expect(hook.result.current.loginPrefillEmail).toBe('maria@exemplo.com');
    expect(hook.result.current.sessionNotice).toContain('sessão expirou');
  });

  test('AuthScreen mostra e-mail pré-preenchido e aviso; editar limpa o aviso', async () => {
    openLoginDirect();
    render(
      <AuthScreen
        onAuthenticated={mock(() => {})}
        initialEmail="maria@exemplo.com"
        sessionNotice="Sua sessão expirou. Entre novamente."
      />
    );
    const email = screen.getByLabelText('E-mail') as HTMLInputElement;
    expect(email.value).toBe('maria@exemplo.com');
    expect(screen.getByText(/sessão expirou/)).toBeTruthy();
    fireEvent.change(email, { target: { value: 'outra@exemplo.com' } });
    expect(screen.queryByText(/sessão expirou/)).toBeNull();
  });
});

describe('reset sem token e alvos de toque', () => {
  test('link expirado: sem campo de senha, só erro e caminhos de 44px', () => {
    render(
      <AuthScreen
        onAuthenticated={mock(() => {})}
        recoveryError="Este link de redefinição é inválido ou expirou."
      />
    );
    expect(screen.queryByLabelText('Nova senha')).toBeNull();
    expect(screen.getByText(/inválido ou expirou/)).toBeTruthy();
    for (const name of ['Solicitar um novo link', 'Voltar para entrar']) {
      const btn = screen.getByRole('button', { name });
      expect(btn.className).toContain('min-h-11');
    }
  });

  test('abas são tab de 44px', () => {
    openLoginDirect();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    for (const name of ['Entrar', 'Criar conta']) {
      const tab = screen.getByRole('tab', { name });
      expect(tab.className).toContain('min-h-11');
    }
    expect(
      screen.getByRole('tab', { name: 'Entrar' }).getAttribute('aria-selected')
    ).toBe('true');
  });
});

describe('foco nas trocas de modo e submit inválido', () => {
  test('esqueci a senha foca o título novo', async () => {
    openLoginDirect();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(
      screen.getByRole('button', { name: 'Esqueci minha senha' })
    );
    const heading = screen.getByRole('heading', {
      name: 'Esqueci minha senha',
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  test('submit inválido foca o primeiro campo com erro', async () => {
    openLoginDirect();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    const submit = screen
      .getAllByRole('button', { name: 'Entrar' })
      .find((b) => (b as HTMLButtonElement).type === 'submit');
    if (!submit) throw new Error('submit não encontrado');
    await user.click(submit);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByLabelText('E-mail'))
    );
  });
});

describe('mensagem de sucesso não fica velha', () => {
  test('editar e-mail limpa o "enviamos o link"', async () => {
    openLoginDirect();
    globalThis.fetch = mock(async () =>
      jsonResponse({ message: 'Se o e-mail estiver cadastrado, link enviado para o seu e-mail.' })
    ) as typeof fetch;
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(
      screen.getByRole('button', { name: 'Esqueci minha senha' })
    );
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'maria@exemplo.com' },
    });
    await user.click(
      screen.getByRole('button', { name: 'Enviar link de redefinição' })
    );
    await screen.findByText(/link enviado para o seu e-mail/);
    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'outra@exemplo.com' },
    });
    expect(screen.queryByText(/link enviado para o seu e-mail/)).toBeNull();
  });
});

describe('aceite de termos sem marcar sem querer', () => {
  test('tocar no texto ou no link não marca o checkbox', async () => {
    openLoginDirect();
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('tab', { name: 'Criar conta' }));
    const checkbox = screen.getByLabelText(
      /Li e aceito/
    ) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    await user.click(screen.getByText(/Li e aceito os/));
    expect(checkbox.checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Termos de Uso' }));
    expect(checkbox.checked).toBe(false);
    // folha de leitura abriu
    expect(
      screen.getByRole('dialog', { name: 'Termos de Uso' })
    ).toBeTruthy();
  });
});

describe('carrossel com pausa e sem aria-live', () => {
  test('botão de pausar existe e conteúdo rotativo não anuncia', () => {
    const { container } = render(
      <AuthScreen onAuthenticated={mock(() => {})} />
    );
    expect(
      screen.getByRole('button', { name: 'Pausar avanço automático' })
    ).toBeTruthy();
    expect(container.querySelector('[aria-live]')).toBeNull();
  });
});

describe('durante o envio tudo trava', () => {
  test('campos e abas desabilitam enquanto o login processa', async () => {
    openLoginDirect();
    let resolveFetch: ((r: Response) => void) | null = null;
    globalThis.fetch = mock(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    ) as typeof fetch;
    render(<AuthScreen onAuthenticated={mock(() => {})} />);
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
    if (!submit) throw new Error('submit não encontrado');
    await user.click(submit);
    await screen.findByText('Processando...');
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Senha') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('tab', { name: 'Criar conta' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole('button', {
          name: 'Ver apresentação do Lumen',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    await act(async () => {
      resolveFetch?.(
        jsonResponse({
          user: { id: 'usr_1', name: 'Maria', email: 'maria@exemplo.com' },
        })
      );
    });
  });
});
