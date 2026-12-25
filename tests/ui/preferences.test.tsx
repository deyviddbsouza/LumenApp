/**
 * Interface: preferências sincronizadas na conta (conta vence o
 * cache, primeira vez sobe o aparelho, mudança manda patch parcial,
 * sem rede o cache continua) e menu do Perfil sem entradas
 * duplicadas (renda dentro de Dados pessoais; assinaturas dentro
 * de Contas e cartões; importar/exportar/limpar no grupo Dados).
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
import { PRIVACY_BOOT_KEY, privacyHiddenKey } from '../../src/utils/privacy';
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
        ...(patch.privacyHidden !== undefined
          ? { privacyHidden: patch.privacyHidden }
          : {}),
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
      privacyHidden: false,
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

  test('olho começa do cache de boot, sem piscar os saldos', () => {
    window.localStorage.setItem(PRIVACY_BOOT_KEY, 'true');
    const hook = renderHook(() => usePreferences(null, () => {}));
    expect(hook.result.current.privacyHidden).toBe(true);
  });

  test('conta vence o boot: olho da conta manda e atualiza o cache', async () => {
    window.localStorage.setItem(PRIVACY_BOOT_KEY, 'true');
    window.localStorage.setItem(privacyHiddenKey(baseUser.id), 'true');
    const calls = mockPreferencesFetch(okPreferences);
    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: {
            theme: 'light',
            reminders: DEFAULT_REMINDER_PREFS,
            privacyHidden: false,
          },
        },
        () => {}
      )
    );
    await waitFor(() =>
      expect(hook.result.current.privacyHidden).toBe(false)
    );
    expect(calls).toHaveLength(0);
    expect(window.localStorage.getItem(privacyHiddenKey(baseUser.id))).toBe(
      'false'
    );
    expect(window.localStorage.getItem(PRIVACY_BOOT_KEY)).toBe('false');
  });

  test('conta antiga sem a chave sobe a escolha do aparelho uma vez', async () => {
    window.localStorage.setItem(privacyHiddenKey(baseUser.id), 'true');
    // Servidor mescla: patch só do olho devolve o tema que já estava.
    const calls = mockPreferencesFetch((patch) =>
      okPreferences({ theme: 'dark', ...patch })
    );
    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: { theme: 'dark', reminders: DEFAULT_REMINDER_PREFS },
        },
        () => {}
      )
    );
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ privacyHidden: true });
    expect(hook.result.current.privacyHidden).toBe(true);
    // Tema da conta continua vencendo; só o olho subiu.
    expect(hook.result.current.themePreference).toBe('dark');
  });

  test('alternar o olho é otimista, grava cache e manda patch parcial', async () => {
    const calls = mockPreferencesFetch(okPreferences);
    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: {
            theme: 'light',
            reminders: DEFAULT_REMINDER_PREFS,
            privacyHidden: false,
          },
        },
        () => {}
      )
    );
    act(() => hook.result.current.handleTogglePrivacy());
    expect(hook.result.current.privacyHidden).toBe(true);
    expect(window.localStorage.getItem(privacyHiddenKey(baseUser.id))).toBe(
      'true'
    );
    expect(window.localStorage.getItem(PRIVACY_BOOT_KEY)).toBe('true');
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ privacyHidden: true });

    act(() => hook.result.current.handleTogglePrivacy());
    expect(hook.result.current.privacyHidden).toBe(false);
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ privacyHidden: false });
  });

  test('sem rede, alternar o olho fica no aparelho', async () => {
    globalThis.fetch = mock(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const hook = renderHook(() =>
      usePreferences(
        {
          ...baseUser,
          preferences: {
            theme: 'light',
            reminders: DEFAULT_REMINDER_PREFS,
            privacyHidden: false,
          },
        },
        () => {}
      )
    );
    act(() => hook.result.current.handleTogglePrivacy());
    expect(hook.result.current.privacyHidden).toBe(true);
    expect(window.localStorage.getItem(privacyHiddenKey(baseUser.id))).toBe(
      'true'
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(hook.result.current.privacyHidden).toBe(true);
  });
});

function renderProfile(onNavigate = mock(() => {}), onOpenImport?: () => void) {
  render(
    <ProfileView
      privacyHidden={false}
      user={baseUser}
      state={makeState()}
      onUserUpdated={() => {}}
      onClearFinancialData={async () => false}
      onLogout={() => {}}
      onNavigate={onNavigate}
      onOpenImport={onOpenImport}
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

describe('menu do Perfil: sem entradas duplicadas', () => {
  const MENU_LABELS = [
    'Dados pessoais',
    'Informações extras',
    'Segurança',
    'Contas e cartões',
    'Lembretes',
    'Tema',
    'Categorias',
    'Importar extrato',
    'Exportar dados',
    'Limpar meus dados',
  ];

  test('cada destino aparece uma vez; atalhos duplicados saíram', () => {
    renderProfile();
    const buttons = screen.getAllByRole('button');
    for (const label of MENU_LABELS) {
      const matches = buttons.filter((el) =>
        el.textContent?.startsWith(label)
      );
      expect(matches.length).toBe(1);
    }
    // Atalhos que duplicavam destino não existem mais como item.
    expect(
      buttons.some((el) => el.textContent?.startsWith('Renda mensal'))
    ).toBe(false);
    expect(
      buttons.some((el) => el.textContent?.startsWith('Assinaturas'))
    ).toBe(false);
    // Descoberta compensada no subtítulo da entrada destino.
    expect(menuButton('Dados pessoais').textContent).toContain(
      'renda mensal'
    );
    expect(menuButton('Contas e cartões').textContent).toContain(
      'assinaturas'
    );
  });

  test('Dados pessoais abre a seção com o campo de renda; clicar de novo fecha', async () => {
    renderProfile();
    const user = userEvent.setup({ delay: null });

    await user.click(menuButton('Dados pessoais'));
    expect(
      await screen.findByLabelText(/Renda mensal declarada/)
    ).toBeTruthy();
    expect(menuButton('Dados pessoais').getAttribute('aria-expanded')).toBe(
      'true'
    );

    await user.click(menuButton('Dados pessoais'));
    await waitFor(() =>
      expect(screen.queryByLabelText(/Renda mensal declarada/)).toBeNull()
    );
    expect(menuButton('Dados pessoais').getAttribute('aria-expanded')).toBe(
      'false'
    );
  });

  test('Contas e cartões navega (sem aria-expanded) e a tela tem Assinaturas', async () => {
    const onNavigate = renderProfile();
    const user = userEvent.setup({ delay: null });

    const contas = menuButton('Contas e cartões');
    expect(contas.getAttribute('aria-expanded')).toBeNull();
    await user.click(contas);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('accounts');

    render(
      <AccountsAndCardsView
        state={makeState()}
        privacyHidden={false}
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
    expect(
      screen.getByRole('heading', { name: 'Assinaturas' })
    ).toBeTruthy();
  });

  test('grupo Dados concentra importar, exportar e limpar, nessa ordem', async () => {
    const onOpenImport = mock(() => {});
    renderProfile(mock(() => {}), onOpenImport);
    const user = userEvent.setup({ delay: null });

    const labels = screen
      .getAllByRole('button')
      .map((el) => el.textContent ?? '');
    const dadosIdx = MENU_LABELS.slice(7).map((label) =>
      labels.findIndex((text) => text.startsWith(label))
    );
    expect(dadosIdx[0]).toBeGreaterThan(-1);
    expect(dadosIdx[0]).toBeLessThan(dadosIdx[1] ?? 0);
    expect(dadosIdx[1]).toBeLessThan(dadosIdx[2] ?? 0);

    // Importar é ação (modal), não seção: sem aria-expanded.
    const importar = menuButton('Importar extrato');
    expect(importar.getAttribute('aria-expanded')).toBeNull();
    await user.click(importar);
    expect(onOpenImport).toHaveBeenCalledTimes(1);

    // Exportar e limpar abrem as seções de sempre, um ativo por vez.
    await user.click(menuButton('Exportar dados'));
    expect(
      await screen.findByRole('heading', { name: 'Exportar meus dados' })
    ).toBeTruthy();
    expect(menuButton('Exportar dados').getAttribute('aria-expanded')).toBe(
      'true'
    );
    await user.click(menuButton('Limpar meus dados'));
    expect(
      await screen.findByRole('heading', { name: 'Controle da Conta' })
    ).toBeTruthy();
    expect(menuButton('Exportar dados').getAttribute('aria-expanded')).toBe(
      'false'
    );
    expect(
      menuButton('Limpar meus dados').getAttribute('aria-expanded')
    ).toBe('true');
  });
});
