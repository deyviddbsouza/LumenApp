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
