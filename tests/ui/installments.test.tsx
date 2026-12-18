/**
 * Interface: parcelas em grupo — excluir pede escopo e editar mostra
 * o seletor de alcance; criação avisa que as futuras serão criadas.
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TransactionsView } from '../../src/components/views/TransactionsView';
import { TransactionModal } from '../../src/components/TransactionModal';
import { makeState, makeTx, SELECTED_MONTH } from './fixtures';
import type { CreditCard } from '../../src/types/lumen';

const card: CreditCard = {
  id: 'card-1',
  name: 'Ultravioleta',
  issuer: 'Nubank',
  lastFour: '1234',
  limitCents: 1_000_000,
  closingDay: 10,
  dueDay: 17,
  network: 'Mastercard',
};

const groupTxs = [3, 4, 5].map((n) =>
  makeTx({
    id: `tx-notebook-${n}`,
    title: 'Notebook',
    amountCents: 30_000,
    category: 'Equipamentos',
    accountId: '',
    cardId: 'card-1',
    date: `2026-12-1${n}`,
    status: 'pending',
    installmentCurrent: n,
    installmentTotal: 12,
    installmentGroupId: 'grp-1',
  })
);

describe('parcelas em grupo (interface)', () => {
  test('excluir parcela de grupo pede escopo antes de excluir', async () => {
    const user = userEvent.setup({ delay: null });
    const onDeleteTransaction = mock(() => {});
    render(
      <TransactionsView
        state={makeState({ cards: [card], transactions: groupTxs })}
        selectedMonth={SELECTED_MONTH}
        categoryFilter="all"
        privacyHidden={false}
        onCategoryFilterChange={() => {}}
        onAddTransaction={() => {}}
        onEditTransaction={() => {}}
        onTogglePaid={() => {}}
        onDeleteTransaction={onDeleteTransaction}
        onImportTransactions={async () => 0}
        onAdjustAccountBalance={async () => {}}
      />
    );

    const menus = screen.getAllByRole('button', {
      name: 'Mais ações para Notebook',
    });
    await user.click(menus[0]!);
    await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
    // Não excluiu ainda: abriu a escolha de escopo.
    expect(onDeleteTransaction).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Excluir parcela/)).toBeTruthy();

    await user.click(
      within(dialog).getByRole('button', { name: 'Esta e as futuras' })
    );
    expect(onDeleteTransaction).toHaveBeenCalledTimes(1);
    const [id, scope] = onDeleteTransaction.mock.calls[0] as unknown as [
      string,
      string,
    ];
    expect(id).toMatch(/^tx-notebook-/);
    expect(scope).toBe('future');
  });

  test('editar parcela de grupo mostra escopo e manda no salvamento', async () => {
    const user = userEvent.setup({ delay: null });
    const onSave = mock(() => {});
    render(
      <TransactionModal
        open
        accounts={makeState().accounts}
        cards={[card]}
        editingTransaction={groupTxs[0]}
        installmentGroupSize={3}
        onClose={() => {}}
        onSave={onSave}
      />
    );

    const scopeSelect = screen.getByLabelText('Aplicar alteração em');
    await user.selectOptions(scopeSelect, 'future');
    await user.click(screen.getByRole('button', { name: /salvar/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const [input, existingId] = onSave.mock.calls[0] as unknown as [
      { installmentScope?: string; installmentAmountMode?: string },
      string,
    ];
    expect(existingId).toBe('tx-notebook-3');
    expect(input.installmentScope).toBe('future');
    expect(input.installmentAmountMode).toBe('installment');
  });

  test('criar parcelado avisa que as futuras serão criadas', async () => {
    const user = userEvent.setup({ delay: null });
    render(
      <TransactionModal
        open
        accounts={makeState().accounts}
        cards={[card]}
        defaultMode="card"
        onClose={() => {}}
        onSave={() => {}}
      />
    );
    await user.type(screen.getByLabelText('Total parcelas'), '12');
    expect(
      screen.getByText(/criamos as parcelas 1 a 12 com datas mensais/)
    ).toBeTruthy();
  });
});
