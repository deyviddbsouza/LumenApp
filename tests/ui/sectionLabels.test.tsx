/**
 * Interface: nome de tela único entre desktop e celular — a sidebar
 * e a barra inferior mostram os mesmos rótulos (fonte única em
 * utils/sectionLabels.ts), e o título da TopBar acompanha.
 * Antes: "Dashboard"/"Meu Perfil" no desktop contra
 * "Principal"/"Mais" no celular.
 */
import { describe, expect, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import { MobileBottomNav, Sidebar } from '../../src/components/Sidebar';
import { TopBar } from '../../src/components/TopBar';
import { SECTION_LABELS } from '../../src/utils/sectionLabels';
import type { AuthUser } from '../../src/data/apiClient';

const user: AuthUser = {
  id: 'usr-1',
  name: 'Deyvid Barbosa',
  email: 'deyvid@exemplo.com',
  avatarColor: '#0F172A',
  customFields: [],
  createdAt: '2026-12-15T00:00:00.000Z',
};

describe('Nomes de tela unificados (interface)', () => {
  test('sidebar e barra inferior usam os mesmos rótulos', () => {
    render(
      <>
        <Sidebar
          user={user}
          activeSection="overview"
          onSelectSection={() => {}}
          onLogout={() => {}}
          onClearAllData={() => {}}
        />
        <MobileBottomNav
          activeSection="overview"
          onSelectSection={() => {}}
          onNewTransaction={() => {}}
        />
      </>,
    );
    const sidebar = screen.getByLabelText('Navegação principal');
    const bottomNav = screen.getByLabelText('Navegação inferior');
    // Telas presentes nas duas navegações: mesmo nome nos dois lados.
    for (const label of [
      SECTION_LABELS.overview,
      SECTION_LABELS.transactions,
      SECTION_LABELS.budgets,
      SECTION_LABELS.profile,
    ]) {
      expect(within(sidebar).getByText(label)).toBeTruthy();
      expect(within(bottomNav).getByText(label)).toBeTruthy();
    }
    // Contas e Cartões só existe na sidebar (no celular mora em Mais).
    expect(within(sidebar).getByText(SECTION_LABELS.accounts)).toBeTruthy();
    // Nomes antigos não voltam em nenhuma das duas.
    expect(screen.queryByText('Dashboard')).toBeNull();
    expect(screen.queryByText('Meu Perfil')).toBeNull();
  });

  test('título da TopBar é o mesmo nome da navegação', () => {
    const { rerender } = render(
      <TopBar
        user={user}
        activeSection="overview"
        selectedMonth="2026-12"
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenProfile={() => {}}
      />,
    );
    expect(
      screen.getByRole('heading', { name: SECTION_LABELS.overview }),
    ).toBeTruthy();
    rerender(
      <TopBar
        user={user}
        activeSection="profile"
        selectedMonth="2026-12"
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenProfile={() => {}}
      />,
    );
    expect(
      screen.getByRole('heading', { name: SECTION_LABELS.profile }),
    ).toBeTruthy();
  });
});
