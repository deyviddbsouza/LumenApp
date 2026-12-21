/**
 * Interface: Exportar dados abre a seção dentro do Perfil e baixa o
 * JSON; Importar extrato chama o modal sem sair do Perfil; Segurança
 * tem "Sair de todos os aparelhos" com senha (erro sem deslogar,
 * sucesso desloga); rodapé com versão e Privacidade/Termos/Suporte.
 */
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { render, screen, waitFor } from '@testing-library/react';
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
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
});

function renderProfile(overrides: {
  onLogout?: () => void;
  onOpenImport?: () => void;
} = {}) {
  render(
    <ProfileView
      privacyHidden={false}
      user={baseUser}
      state={makeState()}
      onUserUpdated={() => {}}
      onClearFinancialData={async () => false}
      onLogout={overrides.onLogout ?? (() => {})}
      onNavigate={() => {}}
      onOpenImport={overrides.onOpenImport}
      onSaveCategory={async () => true}
      onDeleteCategory={() => {}}
      reminderPrefs={DEFAULT_REMINDER_PREFS}
      onReminderPrefsChange={() => {}}
      themePreference="light"
      onThemePreferenceChange={() => {}}
    />
  );
}

describe('Perfil: exportar, importar, sessões e rodapé (interface)', () => {
  test('Exportar dados abre a seção no Perfil e baixa o JSON', async () => {
    const fetchMock = mock(async (input: unknown) => {
      expect(String(input)).toBe('/api/data/export');
      return new Response(JSON.stringify({ profile: { email: baseUser.email } }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': 'attachment; filename="lumen-dados-2026-12-16.json"',
        },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    URL.createObjectURL = mock(() => 'blob:lumen-export') as typeof URL.createObjectURL;
    URL.revokeObjectURL = mock(() => {}) as typeof URL.revokeObjectURL;
    const clicks: Array<{ download: string; href: string }> = [];
    const originalClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clicks.push({ download: this.download, href: this.href });
    };

    try {
      renderProfile();
      const user = userEvent.setup({ delay: null });
      await user.click(screen.getByRole('button', { name: /Exportar dados/ }));

      expect(screen.getByText('Exportar meus dados')).toBeTruthy();
      expect(screen.getByText(/só os últimos 4/)).toBeTruthy();
      await user.click(
        screen.getByRole('button', { name: /Baixar meus dados \(JSON\)/ })
      );

      await waitFor(() =>
        expect(screen.getByText(/lumen-dados-2026-12-16\.json gerado/)).toBeTruthy()
      );
      expect(clicks).toHaveLength(1);
      expect(clicks[0]?.download).toBe('lumen-dados-2026-12-16.json');
    } finally {
      HTMLAnchorElement.prototype.click = originalClick;
    }
  });

  test('Importar extrato abre o modal sem sair do Perfil', async () => {
    const onOpenImport = mock(() => {});
    renderProfile({ onOpenImport });
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: /Importar extrato/ }));
    expect(onOpenImport).toHaveBeenCalledTimes(1);
  });

  test('Sair de todos: sem senha avisa, errada não desloga, certa desloga', async () => {
    const onLogout = mock(() => {});
    globalThis.fetch = mock(async (input: unknown, init?: RequestInit) => {
      expect(String(input)).toBe('/api/auth/logout-all');
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        currentPassword?: string;
      };
      if (body.currentPassword !== 'SenhaForte1!') {
        return new Response(
          JSON.stringify({ error: 'Senha atual incorreta. Confira e tente de novo.' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    renderProfile({ onLogout });
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByRole('button', { name: /^Segurança/ }));
    await user.click(
      screen.getByRole('button', { name: 'Sair de todos os aparelhos' })
    );
    expect(screen.getByText(/inclusive neste/)).toBeTruthy();

    // Sem senha: avisa junto do campo, sem chamar o servidor.
    await user.click(
      screen.getByRole('button', { name: 'Sair de todos os aparelhos' })
    );
    expect(
      screen.getByText(/Informe sua senha atual para sair de todos/)
    ).toBeTruthy();
    expect(onLogout).not.toHaveBeenCalled();

    // Há dois "Senha atual" na seção (trocar senha e sessões).
    const field = document.getElementById('logout-all-password') as HTMLInputElement;
    expect(field).toBeTruthy();
    await user.type(field, 'errada');
    await user.click(
      screen.getByRole('button', { name: 'Sair de todos os aparelhos' })
    );
    await waitFor(() =>
      expect(screen.getByText(/você continua conectado/)).toBeTruthy()
    );
    expect(onLogout).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, 'SenhaForte1!');
    await user.click(
      screen.getByRole('button', { name: 'Sair de todos os aparelhos' })
    );
    await waitFor(() => expect(onLogout).toHaveBeenCalledTimes(1));
  });

  test('rodapé: versão e Privacidade/Termos/Suporte abrem no Perfil', async () => {
    renderProfile();
    const user = userEvent.setup({ delay: null });

    expect(screen.getByText(/Lumen · versão/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Privacidade' }));
    expect(screen.getByText(/Não vendemos seus dados/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Termos' }));
    expect(screen.getByText(/não movimenta dinheiro/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Suporte' }));
    expect(screen.getByText(/fale com o desenvolvedor/i)).toBeTruthy();
  });
});
