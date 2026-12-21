/**
 * Interface: Contas e Cartões — resumo sem repetir o título da tela
 * e um CTA por card no vazio (mesmo padrão do Planejamento).
 */
import { describe, expect, mock, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountsAndCardsView } from '../../src/components/views/AccountsAndCardsView';
import type { LumenState } from '../../src/data/lumenRepository';
import { makeState } from './fixtures';

function renderAccounts(state: LumenState, privacyHidden = false) {
  const handlers = {
    onAddAccount: mock(() => {}),
    onEditAccount: mock(() => {}),
    onDeleteAccount: mock(() => {}),
    onAdjustAccountBalance: mock(async () => {}),
    onAddCard: mock(() => {}),
    onEditCard: mock(() => {}),
    onDeleteCard: mock(() => {}),
    onPayCardInvoice: mock(async () => {}),
    onAddSubscription: mock(() => {}),
    onEditSubscription: mock(() => {}),
    onToggleSubscription: mock(() => {}),
    onDeleteSubscription: mock(() => {}),
  };
  render(
    <AccountsAndCardsView
      state={state}
      privacyHidden={privacyHidden}
      {...handlers}
    />
  );
  return handlers;
}

const emptyState = () =>
  makeState({ accounts: [], cards: [], subscriptions: [], transactions: [] });

describe('Contas e Cartões (interface)', () => {
  test('vazio: resumo sem repetir a tela e um CTA por card', async () => {
    const user = userEvent.setup({ delay: null });
    const handlers = renderAccounts(emptyState());

    // Card de resumo não repete o título da tela (TopBar).
    expect(screen.getByRole('heading', { name: 'Resumo' })).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Contas e Cartões' })
    ).toBeNull();
    expect(screen.getByText('Saldo total')).toBeTruthy();
    expect(screen.getByText(/Faturas em aberto/)).toBeTruthy();

    // Um CTA por card: sem "+ Nova/Novo" duplicando o estado vazio.
    expect(
      screen.getAllByRole('button', { name: /Criar primeira conta/ })
    ).toHaveLength(1);
    expect(
      screen.getAllByRole('button', { name: /Adicionar cartão/ })
    ).toHaveLength(1);
    expect(
      screen.getAllByRole('button', { name: /Adicionar assinatura/ })
    ).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Nova conta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Novo cartão' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Nova assinatura' })
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: /Criar primeira conta/ })
    );
    expect(handlers.onAddAccount).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: /Adicionar cartão/ }));
    expect(handlers.onAddCard).toHaveBeenCalledTimes(1);
    await user.click(
      screen.getByRole('button', { name: /Adicionar assinatura/ })
    );
    expect(handlers.onAddSubscription).toHaveBeenCalledTimes(1);
  });

  test('com itens, "+ Nova/Novo" volta ao cabeçalho de cada card', () => {
    renderAccounts(
      makeState({
        cards: [
          {
            id: 'card-1',
            name: 'Cartão principal',
            issuer: 'Nubank',
            lastFour: '1234',
            limitCents: 500000,
            closingDay: 5,
            dueDay: 12,
            network: 'Mastercard',
          },
        ],
        subscriptions: [
          {
            id: 'sub-1',
            name: 'Streaming',
            category: 'Assinaturas',
            amountCents: 3990,
            billingCycle: 'monthly',
            nextBillingDate: '2027-01-15',
            accountId: 'acc-1',
            status: 'active',
          },
        ],
      })
    );
    // makeState já traz uma conta.
    expect(screen.getByRole('button', { name: 'Nova conta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo cartão' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Nova assinatura' })
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Criar primeira conta/ })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Adicionar cartão/ })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Adicionar assinatura/ })
    ).toBeNull();
  });

  test('resumo mascara saldo e faturas no modo privacidade', () => {
    renderAccounts(makeState(), true);
    expect(screen.getByRole('heading', { name: 'Resumo' })).toBeTruthy();
    // Saldo total + faturas em aberto (+ custo de assinaturas vazio).
    expect(screen.getAllByText(/R\$ ••••••/).length).toBeGreaterThanOrEqual(2);
  });
});
