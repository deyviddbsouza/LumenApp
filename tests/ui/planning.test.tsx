/**
 * Interface: Planejamento — estados Atenção/Estourou e aporte rápido.
 * O Desfazer do aporte (delta certo) é coberto em undo.test.tsx,
 * onde o hook real roda com a API mockada.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BudgetsAndGoalsView } from '../../src/components/views/BudgetsAndGoalsView';
import type { LumenState } from '../../src/data/lumenRepository';
import { makeState, makeTx, SELECTED_MONTH } from './fixtures';

function renderPlanning(state: LumenState) {
  const handlers = {
    onAddBudget: mock(() => {}),
    onEditBudget: mock(() => {}),
    onDeleteBudget: mock(() => {}),
    onAddGoal: mock(() => {}),
    onEditGoal: mock(() => {}),
    onDeleteGoal: mock(() => {}),
    onContributeGoal: mock(() => {}),
  };
  render(
    <BudgetsAndGoalsView
      state={state}
      selectedMonth={SELECTED_MONTH}
      privacyHidden={false}
      {...handlers}
    />
  );
  return handlers;
}

describe('Planejamento (interface)', () => {
  test('orçamento perto do limite mostra "Atenção" e estourado mostra "Estourou"', () => {
    const state = makeState({
      budgets: [
        { id: 'bud-1', category: 'Alimentação', limitCents: 100000 },
        { id: 'bud-2', category: 'Moradia', limitCents: 100000 },
      ],
      transactions: [
        // 90% do limite -> Atenção
        makeTx({ id: 't1', title: 'Mercado', amountCents: 90000 }),
        // 120% do limite -> Estourou
        makeTx({
          id: 't2',
          title: 'Aluguel',
          category: 'Moradia',
          amountCents: 120000,
        }),
      ],
    });
    renderPlanning(state);

    expect(screen.getByText(/Atenção:/)).toBeTruthy();
    expect(screen.getByText(/90%/)).toBeTruthy();
    expect(screen.getByText(/Estourou/)).toBeTruthy();
    // Barra acessível com o percentual.
    expect(
      screen
        .getByRole('progressbar', { name: 'Orçamento de Alimentação usado' })
        .getAttribute('aria-valuenow')
    ).toBe('90');
  });

  test('aporte rápido chama onContributeGoal com o valor sugerido', async () => {
    const user = userEvent.setup({ delay: null });
    const state = makeState({
      goals: [
        {
          id: 'goal-1',
          title: 'Reserva de emergência',
          targetCents: 1000000,
          currentCents: 100000,
          monthlyTargetCents: 50000,
          targetDate: '2027-12-31',
        },
      ],
    });
    const handlers = renderPlanning(state);

    // Sugestões a partir da meta mensal de R$ 500: 125 / 250 / 500.
    await user.click(screen.getByRole('button', { name: /250,00/ }));
    expect(handlers.onContributeGoal).toHaveBeenCalledWith('goal-1', 25000);
  });

  test('aporte livre acima do restante avisa o ajuste', async () => {
    const user = userEvent.setup({ delay: null });
    const state = makeState({
      goals: [
        {
          id: 'goal-1',
          title: 'Viagem',
          targetCents: 100000,
          currentCents: 90000, // faltam R$ 100
          monthlyTargetCents: 0,
          targetDate: '2027-06-30',
        },
      ],
    });
    const handlers = renderPlanning(state);

    await user.click(screen.getByRole('button', { name: 'Adicionar valor' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Valor do aporte' }),
      '50000'
    );
    expect(document.body.textContent).toContain('o aporte será ajustado');

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(handlers.onContributeGoal).toHaveBeenCalledWith('goal-1', 50000, undefined);
  });
});
