/**
 * Interface: ações destrutivas irreversíveis pedem a senha atual —
 * excluir a conta (frase EXCLUIR + senha) e limpar meus dados
 * (modal com senha). Senha errada mostra erro sem fechar, sem
 * apagar o digitado e sem chamar o logout; sem senha, nem chama
 * o servidor.
 */
import { useState } from 'react';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ConfirmDialog,
  type ConfirmRequest,
} from '../../src/components/ConfirmDialog';
import { ProfileView } from '../../src/components/views/ProfileView';
import type { AuthUser } from '../../src/data/apiClient';
import { useData } from '../../src/hooks/useData';
import { DEFAULT_REMINDER_PREFS } from '../../src/utils/reminders';
import { makeState } from './fixtures';

const baseUser: AuthUser = {
  id: 'usr-1',
  name: 'Maria Silva',
  email: 'maria@exemplo.com',
  avatarColor: '#0F172A',
  customFields: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

interface FetchCall {
  url: string;
  method: string;
  body: Record<string, unknown>;
}

function mockFetch(
  handler: (call: FetchCall) => Response
): FetchCall[] {
  const calls: FetchCall[] = [];
  globalThis.fetch = mock(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: FetchCall = {
        url: String(input),
        method: init?.method ?? 'GET',
        body: JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >,
      };
      calls.push(call);
      return handler(call);
    }
  ) as typeof fetch;
  return calls;
}

function jsonResponse(status: number, payload: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function setValue(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

function renderProfile(onLogout = mock(() => {})) {
  render(
    <ProfileView
      privacyHidden={false}
      user={baseUser}
      state={makeState()}
      onUserUpdated={() => {}}
      onClearFinancialData={async () => false}
      onLogout={onLogout}
      onSaveCategory={async () => true}
      onDeleteCategory={() => {}}
      reminderPrefs={DEFAULT_REMINDER_PREFS}
      onReminderPrefsChange={() => {}}
      themePreference="light"
      onThemePreferenceChange={() => {}}
    />
  );
  return onLogout;
}

async function openDeletePanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: /Limpar meus dados/ }));
  await user.click(
    screen.getByRole('button', { name: /Excluir minha conta/ })
  );
  return {
    phrase: screen.getByLabelText('Digite EXCLUIR') as HTMLInputElement,
    password: screen.getByLabelText('Senha atual') as HTMLInputElement,
    confirm: screen.getByRole('button', { name: /Confirmar exclusão/ }),
  };
}

describe('Controle da Conta: ações destrutivas visíveis (interface)', () => {
  test('limpar dados e excluir conta são botões claros, sem duplicação', async () => {
    renderProfile();
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: /Limpar meus dados/ }));

    const clear = screen.getByRole('button', {
      name: /Sua conta continua/,
    });
    const deleteAccount = screen.getByRole('button', {
      name: /Excluir minha conta/,
    });
    expect(clear.className).toContain('min-h-[56px]');
    expect(deleteAccount.className).toContain('min-h-[56px]');
    expect(screen.queryByText(/Apagar apenas lançamentos/)).toBeNull();
    expect(
      screen.getAllByRole('button', { name: /Sua conta continua/ })
    ).toHaveLength(1);
  });
});

describe('Excluir conta: frase + senha atual (interface)', () => {
  test('sem senha não chama o servidor; errada mantém painel e digitado; certa exclui', async () => {
    const calls = mockFetch((call) =>
      call.body.currentPassword === 'senha-certa'
        ? jsonResponse(200, { ok: true })
        : jsonResponse(403, {
            error: 'Senha atual incorreta. Confira e tente de novo.',
          })
    );
    const onLogout = renderProfile();
    const user = userEvent.setup({ delay: null });
    const { phrase, password, confirm } = await openDeletePanel(user);

    expect(password.type).toBe('password');
    expect(password.className).toContain('min-h-[44px]');
    expect(phrase.className).toContain('min-h-[44px]');
    expect((confirm as HTMLButtonElement).disabled).toBe(true);

    setValue(phrase, 'EXCLUIR');
    await user.click(confirm);
    expect(
      await screen.findByText(
        'Informe sua senha atual para excluir a conta.',
        undefined,
        { timeout: 5000 }
      )
    ).toBeTruthy();
    expect(calls).toHaveLength(0);

    setValue(password, 'senha-errada');
    await user.click(confirm);
    expect(
      await screen.findByText(/Senha atual incorreta/, undefined, {
        timeout: 5000,
      })
    ).toBeTruthy();
    expect(onLogout).not.toHaveBeenCalled();
    expect(phrase.value).toBe('EXCLUIR');
    expect(password.value).toBe('senha-errada');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe('DELETE');
    expect(calls[0]?.url).toBe('/api/auth/profile');

    setValue(password, 'senha-certa');
    await user.click(confirm);
    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body.currentPassword).toBe('senha-certa');
  });

  test('cancelar limpa frase e senha', async () => {
    mockFetch(() => jsonResponse(200, { ok: true }));
    renderProfile();
    const user = userEvent.setup({ delay: null });
    const first = await openDeletePanel(user);
    setValue(first.phrase, 'EXCLUIR');
    setValue(first.password, 'senha-certa');

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Senha atual')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: /Excluir minha conta/ })
    );
    expect(
      (screen.getByLabelText('Digite EXCLUIR') as HTMLInputElement).value
    ).toBe('');
    expect(
      (screen.getByLabelText('Senha atual') as HTMLInputElement).value
    ).toBe('');
  });
});

function ClearDataHarness() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const data = useData({
    showToast: () => {},
    askConfirm: setRequest,
    txCategoryFilter: 'all',
    setTxCategoryFilter: () => {},
  });
  return (
    <div>
      <button type="button" onClick={() => void data.handleClearAllData()}>
        Limpar meus dados
      </button>
      <ConfirmDialog
        request={request}
        onCancel={() => {
          setRequest(null);
          data.clearResolveRef.current?.(false);
          data.clearResolveRef.current = null;
        }}
        onClose={() => setRequest(null)}
      />
    </div>
  );
}

describe('Limpar meus dados: modal com senha atual (interface)', () => {
  test('sem senha não chama; errada mantém modal aberto; certa limpa e fecha', async () => {
    const calls = mockFetch((call) =>
      call.body.currentPassword === 'senha-certa'
        ? jsonResponse(200, { ok: true })
        : jsonResponse(403, {
            error: 'Senha atual incorreta. Confira e tente de novo.',
          })
    );
    const user = userEvent.setup({ delay: null });
    render(<ClearDataHarness />);

    await user.click(
      screen.getByRole('button', { name: 'Limpar meus dados' })
    );
    const password = screen.getByLabelText(
      'Senha atual'
    ) as HTMLInputElement;
    expect(password.type).toBe('password');
    expect(password.className).toContain('min-h-[44px]');

    await user.click(
      screen.getByRole('button', { name: 'Sim, apagar tudo' })
    );
    expect(
      await screen.findByText(
        'Informe sua senha atual para continuar.',
        undefined,
        { timeout: 5000 }
      )
    ).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(screen.getByRole('alertdialog')).toBeTruthy();

    setValue(password, 'senha-errada');
    await user.click(
      screen.getByRole('button', { name: 'Sim, apagar tudo' })
    );
    expect(
      await screen.findByText(/Senha atual incorreta/, undefined, {
        timeout: 5000,
      })
    ).toBeTruthy();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(password.value).toBe('senha-errada');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/data/clear');
    expect(calls[0]?.method).toBe('POST');

    setValue(password, 'senha-certa');
    await user.click(
      screen.getByRole('button', { name: 'Sim, apagar tudo' })
    );
    await waitFor(
      () => expect(screen.queryByRole('alertdialog')).toBeNull(),
      { timeout: 5000 }
    );
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body.currentPassword).toBe('senha-certa');
  });
});
