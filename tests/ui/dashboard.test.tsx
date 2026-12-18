/**
 * Interface: Dashboard — Receitas/Despesas navegam para Transações
 * já filtradas (callback que o App liga à aba + filtro).
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OverviewView } from '../../src/components/views/OverviewView';
import { makeState, SELECTED_MONTH } from './fixtures';

describe('Dashboard (interface)', () => {
  test('Receitas e Despesas pedem Transações filtrada pelo tipo', async () => {
    const user = userEvent.setup({ delay: null });
    const onViewTransactionsByType = mock(() => {});

    render(
      <OverviewView
        user={{
          id: 'user-1',
          name: 'Deyvid',
          email: 'deyvid@example.com',
          avatarColor: '#F59E0B',
          customFields: [],
          createdAt: '2026-12-01T00:00:00.000Z',
        }}
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={false}
        onTogglePrivacy={() => {}}
        onShiftMonth={() => {}}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={onViewTransactionsByType}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Ver receitas do mês em Transações',
      })
    );
    expect(onViewTransactionsByType).toHaveBeenCalledWith('income');

    await user.click(
      screen.getByRole('button', {
        name: 'Ver despesas do mês em Transações',
      })
    );
    expect(onViewTransactionsByType).toHaveBeenCalledWith('expense');
    expect(onViewTransactionsByType).toHaveBeenCalledTimes(2);
  });
});

describe('Dashboard — saldo (estoque) separado do resultado (fluxo)', () => {
  const renderOverview = (privacyHidden: boolean, onShiftMonth = mock(() => {})) =>
    render(
      <OverviewView
        user={{
          id: 'user-1',
          name: 'Deyvid',
          email: 'deyvid@example.com',
          avatarColor: '#F59E0B',
          customFields: [],
          createdAt: '2026-12-01T00:00:00.000Z',
        }}
        state={makeState()}
        selectedMonth={SELECTED_MONTH}
        privacyHidden={privacyHidden}
        onTogglePrivacy={() => {}}
        onShiftMonth={onShiftMonth}
        onQuickCommit={() => {}}
        onNavigate={() => {}}
        reminders={[]}
        onReminderAction={() => {}}
        onFilterByCategory={() => {}}
        onViewTransactionsByType={() => {}}
        onOpenNewTransaction={() => {}}
        onOpenNewAccount={() => {}}
        onOpenNewCard={() => {}}
      />
    );

  test('hero: saldo com contexto, depois movimentação com resultado e variação', async () => {
    const user = userEvent.setup({ delay: null });
    const onShiftMonth = mock(() => {});
    const { container } = renderOverview(false, onShiftMonth);
    const hero = container.querySelector('section')!;
    const text = (hero.textContent ?? '').replace(/\u00a0/g, ' ');

    // Saldo de hoje: só pagos em conta (5.000 − 25 − 400 de novembro).
    expect(text).toContain('Saldo atual em contas');
    expect(text).toContain('R$ 4.575,00');
    expect(text).toContain('Soma de 1 conta');
    // Pendente não saiu do saldo — contexto explícito.
    expect(text).toContain('R$ 1.500,00');
    expect(text).toContain('em despesas pendentes a pagar');

    // Fluxo do mês selecionado, depois do saldo.
    expect(text.indexOf('Saldo atual em contas')).toBeLessThan(
      text.indexOf('Movimentação do mês')
    );
    expect(text.indexOf('Movimentação do mês')).toBeLessThan(
      text.indexOf('Resultado do mês')
    );
    // Resultado de dezembro: 5.000 − (25 + 1.500 pendente).
    expect(text).toContain('+R$ 3.475,00');
    // Novembro foi −400: variação em reais, sem % sobre base negativa.
    expect(text).toContain('+R$ 3.875,00 vs novembro');
    expect(text).not.toContain('% vs novembro');

    // Seletor de mês continua funcionando, agora no bloco do fluxo.
    await user.click(screen.getByRole('button', { name: 'Próximo mês' }));
    expect(onShiftMonth).toHaveBeenCalledWith(1);
  });

  test('privacidade mascara saldo, pendências, resultado e variação', () => {
    const { container } = renderOverview(true);
    const hero = container.querySelector('section')!;
    const text = (hero.textContent ?? '').replace(/\u00a0/g, ' ');
    expect(text).toContain('R$ ••••••');
    expect(text).not.toContain('4.575');
    expect(text).not.toContain('1.500');
    expect(text).not.toContain('3.475');
    expect(text).not.toContain('vs novembro');
  });
});
