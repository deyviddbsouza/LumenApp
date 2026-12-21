/**
 * Interface: card de perfil reorganizado — identidade agrupada,
 * cores em radiogroup de uma linha (6 radios, selecionada marcada),
 * stats e completude visíveis.
 */
import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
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
