/**
 * Interface: evolução mensal de 6 meses — tooltip por toque/teclado
 * com sinal, tabela sr-only, privacidade e estado vazio com ação.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MonthlyEvolutionChart } from '../../src/components/MonthlyEvolutionChart';
import { makeTx } from './fixtures';

const txs = [
  makeTx({
    id: 'sal-dez',
    title: 'Salário',
    type: 'income',
    category: 'Salário',
    amountCents: 650000,
    date: '2026-12-05',
  }),
  makeTx({ id: 'alu-dez', title: 'Aluguel', amountCents: 150000, date: '2026-12-08' }),
  makeTx({ id: 'mer-nov', title: 'Mercado', amountCents: 80000, date: '2026-11-12' }),
];

describe('Evolução mensal (interface)', () => {
  test('tooltip começa no mês selecionado e toque troca o mês', async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <MonthlyEvolutionChart
        transactions={txs}
        endMonthKey="2026-12"
        onAddExpense={() => {}}
      />
    );
    const tooltip = screen.getByRole('status');
    expect(tooltip.textContent).toContain('Dezembro de 2026');
    expect(tooltip.textContent).toContain('mês selecionado');
    expect(tooltip.textContent).toContain('+R$');
    expect(tooltip.textContent).toContain('-R$');

    await user.click(
      screen.getByRole('button', { name: /Novembro de 2026: receitas/ })
    );
    expect(screen.getByRole('status').textContent).toContain(
      'Novembro de 2026'
    );
  });

  test('teclado: foco num mês mostra os valores dele', async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <MonthlyEvolutionChart
        transactions={txs}
        endMonthKey="2026-12"
        onAddExpense={() => {}}
      />
    );
    // Tab entra no primeiro mês da janela (julho) e o tooltip acompanha.
    await user.tab();
    expect(screen.getByRole('status').textContent).toContain(
      'Julho de 2026'
    );
    await user.tab();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('status').textContent).toContain(
      'Outubro de 2026'
    );
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status').textContent).toContain(
      'Outubro de 2026'
    );
  });

  test('tabela sr-only com os 6 meses e privacidade oculta valores', () => {
    render(
      <MonthlyEvolutionChart
        transactions={txs}
        endMonthKey="2026-12"
        onAddExpense={() => {}}
        privacyHidden
      />
    );
    expect(screen.getByRole('columnheader', { name: 'Resultado' })).toBeTruthy();
    expect(screen.getAllByText('Valor oculto').length).toBe(18);
    expect(screen.queryByText(/R\$\s?6\.500/)).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('••••••');
  });

  test('sem movimentação: estado vazio com ação', async () => {
    const user = userEvent.setup({ delay: null });
    const onAdd = mock(() => {});
    render(
      <MonthlyEvolutionChart
        transactions={[]}
        endMonthKey="2026-12"
        onAddExpense={onAdd}
      />
    );
    expect(
      screen.getByText('Sem movimentação nos últimos 6 meses')
    ).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Novo lançamento' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});
