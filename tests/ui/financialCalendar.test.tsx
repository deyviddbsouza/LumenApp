import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BudgetsAndGoalsView } from '../../src/components/views/BudgetsAndGoalsView';
import { makeState, SELECTED_MONTH } from './fixtures';

function renderPlanning(privacyHidden: boolean) {
  render(
    <BudgetsAndGoalsView
      state={makeState({})}
      selectedMonth={SELECTED_MONTH}
      privacyHidden={privacyHidden}
      onAddBudget={mock(() => {})}
      onEditBudget={mock(() => {})}
      onDeleteBudget={mock(() => {})}
      onAddGoal={mock(() => {})}
      onEditGoal={mock(() => {})}
      onDeleteGoal={mock(() => {})}
      onContributeGoal={mock(() => {})}
    />
  );
}

describe('Calendário financeiro (interface)', () => {
  test('aba dentro do Planejamento, grade e detalhe do dia', async () => {
    const user = userEvent.setup({ delay: null });
    renderPlanning(false);

    await user.click(screen.getByRole('tab', { name: 'Calendário' }));
    expect(
      screen.getByRole('heading', { name: 'Calendário financeiro' })
    ).toBeTruthy();
    expect(screen.getByRole('grid')).toBeTruthy();
    // Aluguel pendente dia 8 (fixture) aparece no detalhe ao tocar.
    const day8 = screen.getByRole('gridcell', { name: /08\/12\/2026/ });
    await user.click(day8);
    expect(screen.getByText('Aluguel')).toBeTruthy();
    expect(screen.getByText(/Saldo projetado|Dia passado/)).toBeTruthy();
  });

  test('privacidade mascara valores e contagens do calendário', async () => {
    const user = userEvent.setup({ delay: null });
    renderPlanning(true);
    await user.click(screen.getByRole('tab', { name: 'Calendário' }));
    const day8 = screen.getByRole('gridcell', { name: /08\/12\/2026/ });
    expect(day8.getAttribute('aria-label')).not.toContain('1 vencimento');
    await user.click(day8);
    expect(screen.queryByText(/R\$ 1\.500/)).toBeNull();
    expect(screen.getAllByText('R$ ••••••').length).toBeGreaterThan(0);
  });
});
