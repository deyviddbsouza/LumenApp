/**
 * Interface: donut de categorias — toque na fatia mostra tooltip
 * (categoria + valor + %), segundo toque filtra; tabela sr-only e
 * privacidade respeitadas; cor da categoria é fonte única.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CategoryDonutChart } from '../../src/components/CategoryDonutChart';
import { getCategoryColor } from '../../src/utils/formatters';
import { makeTx } from './fixtures';

const txs = [
  makeTx({ id: 't1', title: 'Mercado', amountCents: 30000, category: 'Alimentação' }),
  makeTx({ id: 't2', title: 'Aluguel', amountCents: 10000, category: 'Moradia' }),
];

describe('Donut de categorias (interface)', () => {
  test('toque na fatia mostra tooltip; Ver lançamentos filtra', async () => {
    const user = userEvent.setup({ delay: null });
    const onSelect = mock(() => {});
    const { container } = render(
      <CategoryDonutChart
        transactions={txs}
        onAddExpense={() => {}}
        onSelectCategory={onSelect}
      />
    );
    const slices = container.querySelectorAll('svg circle');
    // primeiro círculo é o fundo; segundo é a maior fatia
    await user.click(slices[1] as Element);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getAllByText(/75%/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Ver lançamentos' }));
    expect(onSelect).toHaveBeenCalledWith('Alimentação');
  });

  test('tabela sr-only presente e privacidade oculta valores', () => {
    render(
      <CategoryDonutChart
        transactions={txs}
        onAddExpense={() => {}}
        privacyHidden
      />
    );
    expect(screen.getByText('Percentual do total')).toBeTruthy();
    expect(screen.getAllByText('Valor oculto').length).toBeGreaterThan(0);
    expect(screen.queryByText(/R\$\s?300/)).toBeNull();
  });

  test('cor da categoria: conhecida fixa, personalizada determinística', () => {
    expect(getCategoryColor('Alimentação')).toBe('#059669');
    expect(getCategoryColor('Pet')).toBe(getCategoryColor('pet'));
    expect(getCategoryColor('Pet')).not.toBe('#64748B');
    expect(getCategoryColor('Viagem')).toBe(getCategoryColor('Viagem'));
  });
});
