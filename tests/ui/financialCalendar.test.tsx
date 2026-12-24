import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BudgetsAndGoalsView } from '../../src/components/views/BudgetsAndGoalsView';
import { makeState, makeTx, SELECTED_MONTH } from './fixtures';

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
    // Aluguel vencido aparece na faixa de vencidos e no detalhe do dia.
    expect(screen.getAllByText('Aluguel').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('heading', { name: /Vencidos/ })).toBeTruthy();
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

  test('legenda inclui transferência e some com privacidade', async () => {
    const user = userEvent.setup({ delay: null });
    const { unmount } = render(
      <BudgetsAndGoalsView
        state={makeState({})}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onAddBudget={mock(() => {})}
        onEditBudget={mock(() => {})}
        onDeleteBudget={mock(() => {})}
        onAddGoal={mock(() => {})}
        onEditGoal={mock(() => {})}
        onDeleteGoal={mock(() => {})}
        onContributeGoal={mock(() => {})}
      />
    );
    await user.click(screen.getByRole('tab', { name: 'Calendário' }));
    expect(screen.getByText('Transferência')).toBeTruthy();
    unmount();
    renderPlanning(true);
    await user.click(screen.getByRole('tab', { name: 'Calendário' }));
    expect(screen.queryByText('Transferência')).toBeNull();
    expect(screen.queryByLabelText('Legenda')).toBeNull();
  });

  test('teclado parte do dia focado, roving tabindex e alvo de 44px', async () => {
    const user = userEvent.setup({ delay: null });
    renderPlanning(false);
    await user.click(screen.getByRole('tab', { name: 'Calendário' }));
    const cells = screen.getAllByRole('gridcell');
    const tabbable = cells.filter(
      (cell) => cell.getAttribute('tabindex') === '0'
    );
    expect(tabbable).toHaveLength(1);
    const day8 = screen.getByRole('gridcell', { name: /08\/12\/2026/ });
    expect(day8.className).toContain('min-w-11');
    expect(day8.className).toContain('min-h-11');
    day8.focus();
    await user.keyboard('{ArrowRight}');
    expect(
      screen.getByRole('heading', { name: /09\/12\/2026/ })
    ).toBeTruthy();
    await user.keyboard('{ArrowDown}');
    expect(
      screen.getByRole('heading', { name: /16\/12\/2026/ })
    ).toBeTruthy();
  });

  test('abas do Planejamento com tabpanel e setas', async () => {
    const user = userEvent.setup({ delay: null });
    renderPlanning(false);
    const budgetsTab = screen.getByRole('tab', {
      name: 'Orçamentos e metas',
    });
    expect(budgetsTab.getAttribute('aria-controls')).toBe(
      'planning-panel-budgets'
    );
    expect(screen.getByRole('tabpanel')).toBeTruthy();
    budgetsTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(
      screen.getByRole('heading', { name: 'Calendário financeiro' })
    ).toBeTruthy();
    expect(
      screen.getByRole('tab', { name: 'Calendário' }).getAttribute(
        'aria-selected'
      )
    ).toBe('true');
  });

  test('mês futuro vazio com vencido antigo mostra vazio e faixa', async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <BudgetsAndGoalsView
        state={makeState({
          transactions: [
            makeTx({
              id: 'tx-vencida',
              title: 'Conta antiga',
              amountCents: 10000,
              date: '2026-11-10',
              status: 'pending',
            }),
          ],
        })}
        selectedMonth="2027-02"
        privacyHidden={false}
        onAddBudget={mock(() => {})}
        onEditBudget={mock(() => {})}
        onDeleteBudget={mock(() => {})}
        onAddGoal={mock(() => {})}
        onEditGoal={mock(() => {})}
        onDeleteGoal={mock(() => {})}
        onContributeGoal={mock(() => {})}
      />
    );
    await user.click(screen.getByRole('tab', { name: 'Calendário' }));
    expect(screen.getByText('Nenhum vencimento neste mês')).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Vencidos/ })).toBeTruthy();
    expect(screen.getByText('Conta antiga')).toBeTruthy();
  });
});
