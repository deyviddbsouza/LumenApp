/**
 * Interface: trocar o e-mail pede a senha atual (o servidor exige
 * currentPassword); sem troca de e-mail, nenhum campo de senha aparece
 * e nada de senha viaja no payload. Senha errada mostra erro junto do
 * campo sem apagar o que foi digitado.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfileView } from '../../src/components/views/ProfileView';
import type { AuthUser } from '../../src/data/apiClient';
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

function mockFetch(handler: (body: Record<string, unknown>) => Response) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = mock(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<
        string,
        unknown
      >;
      calls.push({ url: String(input), body });
      return handler(body);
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

function renderProfile(onUserUpdated = mock((_user: AuthUser) => {})) {
  render(
    <ProfileView
      privacyHidden={false}
      user={baseUser}
      state={makeState()}
      onUserUpdated={onUserUpdated}
      onClearFinancialData={async () => false}
      onLogout={() => {}}
      onSaveCategory={async () => true}
      onDeleteCategory={() => {}}
      reminderPrefs={DEFAULT_REMINDER_PREFS}
      onReminderPrefsChange={() => {}}
      themePreference="light"
      onThemePreferenceChange={() => {}}
    />
  );
  return onUserUpdated;
}

function setValue(input: HTMLInputElement, value: string) {
  fireEvent.change(input, { target: { value } });
}

async function openDadosPessoais(
  user: ReturnType<typeof userEvent.setup>
) {
  await user.click(screen.getByRole('button', { name: /Dados pessoais/ }));
  return screen.getByLabelText('E-mail da conta') as HTMLInputElement;
}

describe('Perfil: troca de e-mail (interface)', () => {
  test('campo Senha atual aparece só ao mudar o e-mail e vai no payload', async () => {
    const calls = mockFetch((body) =>
      jsonResponse(200, {
        user: { ...baseUser, email: String(body.email ?? baseUser.email) },
      })
    );
    const onUserUpdated = renderProfile();
    const user = userEvent.setup({ delay: null });
    const emailInput = await openDadosPessoais(user);

    expect(screen.queryByLabelText('Senha atual')).toBeNull();

    setValue(emailInput, 'nova@exemplo.com');

    const passwordInput = screen.getByLabelText(
      'Senha atual'
    ) as HTMLInputElement;
    expect(passwordInput.type).toBe('password');
    expect(passwordInput.className).toContain('min-h-[44px]');
    expect(screen.getByText(/troca de e-mail de maria@exemplo\.com/)).toBeTruthy();

    setValue(passwordInput, 'senha-certa');
    await user.click(
      screen.getByRole('button', { name: /Salvar informações/ })
    );

    await waitFor(() => expect(onUserUpdated).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('/api/auth/profile');
    expect(calls[0]?.body.email).toBe('nova@exemplo.com');
    expect(calls[0]?.body.currentPassword).toBe('senha-certa');
  });

  test('salvar sem senha não chama o servidor e avisa junto do campo', async () => {
    const calls = mockFetch(() => jsonResponse(200, { user: baseUser }));
    renderProfile();
    const user = userEvent.setup({ delay: null });
    const emailInput = await openDadosPessoais(user);

    setValue(emailInput, 'nova@exemplo.com');
    await user.click(
      screen.getByRole('button', { name: /Salvar informações/ })
    );

    expect(
      await screen.findByText(
        'Informe sua senha atual para confirmar a troca de e-mail.',
        undefined,
        { timeout: 5000 }
      )
    ).toBeTruthy();
    expect(calls).toHaveLength(0);
    expect(emailInput.value).toBe('nova@exemplo.com');
  });

  test('senha errada: erro claro junto do campo, sem perder o digitado', async () => {
    mockFetch(() =>
      jsonResponse(403, {
        error: 'Senha atual incorreta. Confira e tente de novo.',
      })
    );
    const onUserUpdated = renderProfile();
    const user = userEvent.setup({ delay: null });
    const emailInput = await openDadosPessoais(user);
    const nameInput = screen.getByLabelText(
      /Nome completo/
    ) as HTMLInputElement;

    setValue(nameInput, 'Maria Souza');
    setValue(emailInput, 'nova@exemplo.com');
    setValue(screen.getByLabelText('Senha atual') as HTMLInputElement, 'senha-errada');
    await user.click(
      screen.getByRole('button', { name: /Salvar informações/ })
    );

    expect(
      await screen.findByText(
        /Senha atual incorreta\. Confira e tente de novo/,
        undefined,
        { timeout: 5000 }
      )
    ).toBeTruthy();
    expect(onUserUpdated).not.toHaveBeenCalled();
    expect(emailInput.value).toBe('nova@exemplo.com');
    expect(nameInput.value).toBe('Maria Souza');
    expect(
      (screen.getByLabelText('Senha atual') as HTMLInputElement).value
    ).toBe('senha-errada');
  });

  test('só nome muda: sem campo de senha e sem currentPassword no payload', async () => {
    const calls = mockFetch((body) =>
      jsonResponse(200, {
        user: { ...baseUser, name: String(body.name ?? baseUser.name) },
      })
    );
    const onUserUpdated = renderProfile();
    const user = userEvent.setup({ delay: null });
    await openDadosPessoais(user);
    const nameInput = screen.getByLabelText(
      /Nome completo/
    ) as HTMLInputElement;

    setValue(nameInput, 'Maria Souza');
    expect(screen.queryByLabelText('Senha atual')).toBeNull();

    await user.click(
      screen.getByRole('button', { name: /Salvar informações/ })
    );

    await waitFor(() => expect(onUserUpdated).toHaveBeenCalledTimes(1), {
      timeout: 5000,
    });
    expect(calls[0]?.body.email).toBe('maria@exemplo.com');
    expect('currentPassword' in (calls[0]?.body ?? {})).toBe(false);
  });

  test('voltar pro e-mail atual esconde o campo e limpa a senha', async () => {
    mockFetch(() => jsonResponse(200, { user: baseUser }));
    renderProfile();
    const user = userEvent.setup({ delay: null });
    const emailInput = await openDadosPessoais(user);

    setValue(emailInput, 'nova@exemplo.com');
    setValue(screen.getByLabelText('Senha atual') as HTMLInputElement, 'senha-certa');

    setValue(emailInput, 'maria@exemplo.com');
    expect(screen.queryByLabelText('Senha atual')).toBeNull();

    setValue(emailInput, 'outra@exemplo.com');
    expect(
      (screen.getByLabelText('Senha atual') as HTMLInputElement).value
    ).toBe('');
  });
});
