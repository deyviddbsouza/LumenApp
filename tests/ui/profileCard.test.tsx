/**
 * Interface: card de perfil reorganizado — identidade agrupada,
 * cores em radiogroup de uma linha (6 radios, selecionada marcada),
 * stats e completude visíveis.
 */
import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ProfileView } from '../../src/components/views/ProfileView';
import type { AuthUser } from '../../src/data/apiClient';
import { DEFAULT_REMINDER_PREFS } from '../../src/utils/reminders';
import { makeState } from './fixtures';

const user: AuthUser = {
  id: 'usr-1',
  name: 'Deyvid Barbosa',
  email: 'deyvid@exemplo.com',
  avatarColor: '#7C3AED',
  customFields: [],
  createdAt: '2026-12-15T00:00:00.000Z',
};

describe('Perfil: card reorganizado (interface)', () => {
  test('identidade, cores em radiogroup e completude', () => {
    render(
      <ProfileView
        privacyHidden={false}
        user={user}
        state={makeState()}
        onUserUpdated={() => {}}
        onClearFinancialData={async () => false}
        onLogout={() => {}}
        onNavigate={() => {}}
        onSaveCategory={async () => true}
        onDeleteCategory={() => {}}
        reminderPrefs={DEFAULT_REMINDER_PREFS}
        onReminderPrefsChange={() => {}}
        themePreference="light"
        onThemePreferenceChange={() => {}}
      />
    );

    expect(screen.getByRole('heading', { name: 'Deyvid Barbosa' })).toBeTruthy();
    expect(screen.getByText('Conta privada ativa')).toBeTruthy();

    const group = screen.getByRole('radiogroup', { name: 'Cor do perfil' });
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(6);
    expect(group.contains(radios[0]!)).toBe(true);
    const violeta = screen.getByRole('radio', { name: 'Cor Violeta' });
    expect(violeta.getAttribute('aria-checked')).toBe('true');
    for (const radio of radios) {
      if (radio !== violeta) {
        expect(radio.getAttribute('aria-checked')).toBe('false');
      }
      expect(radio.className).toContain('min-h-[44px]');
    }

    expect(screen.getByText('Contas')).toBeTruthy();
    expect(screen.getByText('Cartões')).toBeTruthy();
    expect(screen.getByText('Registros')).toBeTruthy();
    expect(
      screen.getByRole('progressbar', { name: 'Completude do perfil' })
    ).toBeTruthy();
  });
});

describe('Perfil: modo privacidade (interface)', () => {
  // Nome + renda preenchidos = 2 de 8 checks = 25% de completude.
  const richUser: AuthUser = { ...user, monthlyIncomeCents: 850000 };
  const richState = () =>
    makeState({
      cards: [
        {
          id: 'card-1',
          name: 'Cartão principal',
          issuer: 'Nubank',
          lastFour: '1234',
          limitCents: 500000,
          closingDay: 3,
          dueDay: 10,
          network: 'Mastercard',
        },
        {
          id: 'card-2',
          name: 'Cartão reserva',
          issuer: 'Inter',
          lastFour: '5678',
          limitCents: 200000,
          closingDay: 5,
          dueDay: 12,
          network: 'Visa',
        },
      ],
      categories: [
        { id: 'cat-1', name: 'Pets', kind: 'expense', icon: 'paw-print' },
        { id: 'cat-2', name: 'Freela', kind: 'income', icon: 'briefcase' },
      ],
    });

  const renderProfile = (privacyHidden: boolean) =>
    render(
      <ProfileView
        privacyHidden={privacyHidden}
        user={richUser}
        state={richState()}
        onUserUpdated={() => {}}
        onClearFinancialData={async () => false}
        onLogout={() => {}}
        onNavigate={() => {}}
        onSaveCategory={async () => true}
        onDeleteCategory={() => {}}
        reminderPrefs={DEFAULT_REMINDER_PREFS}
        onReminderPrefsChange={() => {}}
        themePreference="light"
        onThemePreferenceChange={() => {}}
      />
    );

  test('privacidade ligada mascara contagens, completude, renda e categorias', () => {
    const { container } = renderProfile(true);

    // Contas (1), Cartões (2) e Registros (4) viram ••.
    expect(screen.getAllByText('••')).toHaveLength(3);
    expect(screen.queryByText('1')).toBeNull();
    expect(screen.queryByText('2')).toBeNull();
    expect(screen.queryByText('4')).toBeNull();

    // Completude: texto, aria e largura da barra não vazam os 25%.
    expect(screen.getByText('••%')).toBeTruthy();
    expect(screen.queryByText('25%')).toBeNull();
    const bar = screen.getByRole('progressbar', {
      name: 'Completude do perfil',
    });
    expect(bar.getAttribute('aria-valuenow')).toBeNull();
    expect(bar.getAttribute('aria-valuetext')).not.toContain('25');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('0%');

    // Subtítulos do menu: renda e contagem de categorias mascaradas.
    expect(
      screen.getByText(/renda mensal de R\$ ••••••/)
    ).toBeTruthy();
    expect(container.textContent).not.toContain('8.500');
    expect(screen.getByText('•• personalizadas')).toBeTruthy();
  });

  test('privacidade desligada mostra os valores normais', () => {
    renderProfile(false);

    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    const bar = screen.getByRole('progressbar', {
      name: 'Completude do perfil',
    });
    expect(bar.getAttribute('aria-valuenow')).toBe('25');
    expect(bar.getAttribute('aria-valuetext')).toContain('25%');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('25%');
    expect(screen.getByText(/renda mensal de R\$ 8\.500,00/)).toBeTruthy();
    expect(screen.getByText('2 personalizadas')).toBeTruthy();
  });

  test('privacidade ligada mascara as contagens da exportação', async () => {
    const actor = userEvent.setup({ delay: null });
    renderProfile(true);

    await actor.click(
      screen.getByRole('button', { name: /Exportar dados/ })
    );

    const resumo = screen.getByRole('list', {
      name: 'Resumo do que será exportado',
    });
    expect(resumo.textContent).toContain('•• contas');
    expect(resumo.textContent).toContain('•• cartões');
    expect(resumo.textContent).toContain('•• lançamentos');
    expect(resumo.textContent).not.toMatch(/\d/);
  });
});
