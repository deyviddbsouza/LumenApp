/**
 * Interface: sem hambúrguer/drawer — a navegação abaixo do desktop é
 * a barra inferior (celular e tablet), e a TopBar começa pelo título.
 */
import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { TopBar } from '../../src/components/TopBar';
import { MobileBottomNav } from '../../src/components/Sidebar';
import type { AuthUser } from '../../src/data/apiClient';

const user: AuthUser = {
  id: 'usr-1',
  name: 'Deyvid Barbosa',
  email: 'deyvid@exemplo.com',
  avatarColor: '#0F172A',
  customFields: [],
  createdAt: '2026-12-15T00:00:00.000Z',
};

describe('Navegação sem hambúrguer (interface)', () => {
  test('TopBar sem botão de menu nem Lançar abaixo do desktop', () => {
    render(
      <TopBar
        user={user}
        activeSection="budgets"
        selectedMonth="2026-12"
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenProfile={() => {}}
      />,
    );
    expect(screen.queryByLabelText('Abrir menu de navegação')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Planejamento' })).toBeTruthy();
    expect(screen.getByLabelText('Ocultar valores')).toBeTruthy();
    // Abaixo do desktop quem lança é o + central (leque); o botão da
    // TopBar só existe no lg+, onde não há barra inferior.
    expect(screen.queryByText('Lançar')).toBeNull();
    const lancar = screen.getByRole('button', { name: /Novo lançamento/ });
    // max-lg:hidden (media query) vence o inline-flex base do Button;
    // um `hidden` puro perderia no CSS gerado.
    expect(lancar.className).toContain('max-lg:hidden');
  });

  test('barra inferior cobre celular e tablet (some só no desktop)', () => {
    render(
      <MobileBottomNav
        activeSection="transactions"
        onSelectSection={() => {}}
        onNewTransaction={() => {}}
      />,
    );
    const nav = screen.getByLabelText('Navegação inferior');
    expect(nav.className).toContain('lg:hidden');
    expect(nav.className).not.toContain('md:hidden');
    for (const label of ['Principal', 'Transações', 'Planejamento', 'Mais']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
  });
});
