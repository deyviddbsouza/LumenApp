/**
 * Interface: preferências sincronizadas na conta (conta vence o
 * cache, primeira vez sobe o aparelho, mudança manda patch parcial,
 * sem rede o cache continua) e menu do Perfil sem duplicado ativo
 * (Renda mensal foca o campo; Assinaturas navega com alvo e a tela
 * de Contas rola até a seção).
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { usePreferences } from '../../src/hooks/usePreferences';
import { ProfileView } from '../../src/components/views/ProfileView';
import { AccountsAndCardsView } from '../../src/components/views/AccountsAndCardsView';
import type { AuthUser } from '../../src/data/apiClient';
import { DEFAULT_REMINDER_PREFS } from '../../src/utils/reminders';
import { reminderPrefsKey } from '../../src/utils/reminders';
import { themePreferenceKey } from '../../src/utils/theme';
import { makeState } from './fixtures';

const baseUser: AuthUser = {
  id: 'usr-prefs',
  name: 'Maria Silva',
  email: 'maria@exemplo.com',
  avatarColor: '#0F172A',
  customFields: [],
  createdAt: '2026-12-01T00:00:00.000Z',
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  window.localStorage.clear();
  document.documentElement.classList.remove('dark');
});

function mockPreferencesFetch(
  respond: (patch: Record<string, unknown>) => Response
) {
  const calls: Array<Record<string, unknown>> = [];
  globalThis.fetch = mock(async (input: unknown, init?: RequestInit) => {
    expect(String(input)).toBe('/api/auth/preferences');
    const patch = JSON.parse(String(init?.body ?? '{}')) as Record<
      string,
      unknown
    >;
    calls.push(patch);
    return respond(patch);
  }) as unknown as typeof fetch;
  return calls;
}

function okPreferences(patch: Record<string, unknown>): Response {
  return new Response(
    JSON.stringify({
      preferences: {
        theme: patch.theme ?? 'light',
        reminders: {
          ...DEFAULT_REMINDER_PREFS,
          ...((patch.reminders as object | undefined) ?? {}),
        },
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

describe('usePreferences: conta vence, cache é só cache', () => {
  test('ao logar, preferências da conta vencem o aparelho sem PATCH', async () => {
    window.localStorage.setItem(themePreferenceKey(baseUser.id), 'dark');
    const calls = mockPreferencesFetch(okPreferences);
    const onAccount = mock(() => {});

    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: {
            theme: 'light',
            reminders: { ...DEFAULT_REMINDER_PREFS, 'card-due': false },
          },
        },
        onAccount
      )
    );

    await waitFor(() => {
      expect(hook.result.current.themePreference).toBe('light');
      expect(hook.result.current.reminderPrefs['card-due']).toBe(false);
    });
    expect(calls).toHaveLength(0);
    // Cache atualizado para o próximo boot não piscar o tema velho.
    expect(window.localStorage.getItem(themePreferenceKey(baseUser.id))).toBe(
      'light'
    );
  });

  test('primeira vez (conta sem preferências) sobe o que está no aparelho', async () => {
    window.localStorage.setItem(themePreferenceKey(baseUser.id), 'dark');
    window.localStorage.setItem(
      reminderPrefsKey(baseUser.id),
      JSON.stringify({ ...DEFAULT_REMINDER_PREFS, 'budget-limit': false })
    );
    const calls = mockPreferencesFetch(okPreferences);

    const hook = renderHook(() =>
      usePreferences({ ...baseUser, preferences: null }, () => {})
    );

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({
      theme: 'dark',
      reminders: { ...DEFAULT_REMINDER_PREFS, 'budget-limit': false },
    });
    expect(hook.result.current.themePreference).toBe('dark');
  });

  test('mudar tema/lembrete é otimista e manda patch parcial', async () => {
    const calls = mockPreferencesFetch((patch) =>
      okPreferences({
        theme: 'dark',
        reminders: {
          ...DEFAULT_REMINDER_PREFS,
          ...((patch.reminders as object | undefined) ?? {}),
        },
        ...patch,
      })
    );
    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: { theme: 'light', reminders: DEFAULT_REMINDER_PREFS },
        },
        () => {}
      )
    );

    act(() => hook.result.current.handleThemePreferenceChange('dark'));
    expect(hook.result.current.themePreference).toBe('dark');
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ theme: 'dark' });

    act(() =>
      hook.result.current.handleReminderPrefsChange({
        ...DEFAULT_REMINDER_PREFS,
        'overdue-pending': false,
      })
    );
    await waitFor(() => expect(calls).toHaveLength(2));
    // Só o tipo que mudou: não apaga escolha de outro aparelho.
    expect(calls[1]).toEqual({ reminders: { 'overdue-pending': false } });
  });

  test('sem rede, a escolha fica no aparelho e nada quebra', async () => {
    globalThis.fetch = mock(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: { theme: 'light', reminders: DEFAULT_REMINDER_PREFS },
        },
        () => {}
      )
    );

    act(() => hook.result.current.handleThemePreferenceChange('dark'));
    expect(hook.result.current.themePreference).toBe('dark');
    expect(window.localStorage.getItem(themePreferenceKey(baseUser.id))).toBe(
      'dark'
    );
    // Dá tempo da rejeição ser tratada sem virar erro não capturado.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(hook.result.current.themePreference).toBe('dark');
  });
});

function renderProfile(onNavigate = mock(() => {})) {
  render(
    <ProfileView
      user={baseUser}
      state={makeState()}
      onUserUpdated={() => {}}
      onClearFinancialData={async () => false}
      onLogout={() => {}}
      onNavigate={onNavigate}
      onSaveCategory={async () => true}
      onDeleteCategory={() => {}}
      reminderPrefs={DEFAULT_REMINDER_PREFS}
      onReminderPrefsChange={() => {}}
      themePreference="light"
      onThemePreferenceChange={() => {}}
    />
  );
  return onNavigate;
}

function menuButton(label: string): HTMLElement {
  const button = screen
    .getAllByRole('button')
    .find((el) => el.textContent?.includes(label));
  if (!button) throw new Error(`item de menu não encontrado: ${label}`);
  return button;
}

describe('menu do Perfil: duplicados diferenciados', () => {
  test('Renda mensal abre Dados focando a renda; só ela fica ativa', async () => {
    renderProfile();
    const user = userEvent.setup({ delay: null });

    await user.click(menuButton('Renda mensal'));
    const income = await screen.findByLabelText(/Renda mensal declarada/);
    await waitFor(() => expect(document.activeElement).toBe(income));
    expect(menuButton('Renda mensal').getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(menuButton('Dados pessoais').getAttribute('aria-expanded')).toBe(
      'false'
    );

    // Item irmão: seção continua aberta, ativo troca.
    await user.click(menuButton('Dados pessoais'));
    expect(screen.getByLabelText(/Renda mensal declarada/)).toBeTruthy();
    expect(menuButton('Dados pessoais').getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(menuButton('Renda mensal').getAttribute('aria-expanded')).toBe(
      'false'
    );

    // Clicar de novo no mesmo item fecha.
    await user.click(menuButton('Dados pessoais'));
    await waitFor(() =>
      expect(screen.queryByLabelText(/Renda mensal declarada/)).toBeNull()
    );
    expect(menuButton('Dados pessoais').getAttribute('aria-expanded')).toBe(
      'false'
    );
  });

  test('Assinaturas navega com alvo; Contas sem alvo; só o clicado ativo', async () => {
    const onNavigate = renderProfile();
    const user = userEvent.setup({ delay: null });

    await user.click(menuButton('Assinaturas'));
    expect(onNavigate).toHaveBeenCalledWith('accounts', 'subscriptions');
    expect(menuButton('Assinaturas').getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(menuButton('Contas e cartões').getAttribute('aria-expanded')).toBe(
      'false'
    );

    await user.click(menuButton('Contas e cartões'));
    expect(onNavigate).toHaveBeenCalledWith('accounts');
    expect(menuButton('Contas e cartões').getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(menuButton('Assinaturas').getAttribute('aria-expanded')).toBe(
      'false'
    );
  });

  test('Contas e Cartões rola até Assinaturas quando recebe o alvo', async () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.textContent?.slice(0, 30) ?? '');
    };
    const onConsumed = mock(() => {});
    try {
      render(
        <AccountsAndCardsView
          state={makeState()}
          privacyHidden={false}
          focusSubscriptionsNonce={123}
          onFocusSubscriptionsConsumed={onConsumed}
          onAddAccount={() => {}}
          onEditAccount={() => {}}
          onDeleteAccount={() => {}}
          onAdjustAccountBalance={async () => {}}
          onAddCard={() => {}}
          onEditCard={() => {}}
          onDeleteCard={() => {}}
          onPayCardInvoice={async () => {}}
          onAddSubscription={() => {}}
          onEditSubscription={() => {}}
          onToggleSubscription={() => {}}
          onDeleteSubscription={() => {}}
        />
      );
      await waitFor(() => expect(onConsumed).toHaveBeenCalled());
      expect(scrolled.join(' ')).toContain('Assinaturas');
      const heading = screen.getByRole('heading', { name: 'Assinaturas' });
      expect(document.activeElement).toBe(heading);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});
