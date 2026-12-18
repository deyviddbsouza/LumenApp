/**
 * Interface: assinatura ativa mostra "Renova em" com a próxima
 * cobrança (que o servidor mantém futura gerando as ocorrências) e
 * pausada deixa claro que não gera lançamentos.
 */
import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { AccountsAndCardsView } from '../../src/components/views/AccountsAndCardsView';
import type { Subscription } from '../../src/types/lumen';
import { makeState } from './fixtures';

const sub = (overrides: Partial<Subscription> = {}): Subscription => ({
  id: 'sub-1',
  name: 'Streaming',
  category: 'Assinaturas',
  amountCents: 3_990,
  billingCycle: 'monthly',
  nextBillingDate: '2027-01-03',
  accountId: 'acc-1',
  status: 'active',
  ...overrides,
});

function renderSubs(subscriptions: Subscription[]) {
  render(
    <AccountsAndCardsView
      state={makeState({ subscriptions })}
      privacyHidden={false}
      onAddAccount={() => {}}
      onEditAccount={() => {}}
      onDeleteAccount={() => {}}
      onAdjustAccountBalance={async () => {}}
      onAddCard={() => {}}
      onEditCard={() => {}}
      onDeleteCard={() => {}}
      onPayCardInvoice={async () => {}}
      onAddSubscription={() => {}}
      onEditSubscription={() => {}}
      onToggleSubscription={() => {}}
      onDeleteSubscription={() => {}}
    />
  );
}

describe('assinaturas geram lançamentos — interface', () => {
  test('ativa mostra Renova em com a próxima cobrança futura', () => {
    renderSubs([sub()]);
    expect(screen.getByText(/Renova em 03\/01\/2027/)).toBeTruthy();
  });

  test('pausada não promete renovação: não gera lançamentos', () => {
    renderSubs([sub({ status: 'canceled' })]);
    expect(screen.getByText(/Pausada · não gera lançamentos/)).toBeTruthy();
    expect(screen.queryByText(/Renova em/)).toBeNull();
  });
});
