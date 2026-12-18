import { describe, expect, test } from 'bun:test';
import {
  buildCashflowProjection,
  createEmptyState,
  getAccountBalanceCents,
  getBudgetSpentCents,
  getCardOpenInvoiceCents,
  type LumenState,
} from '../src/data/lumenRepository';
import { addDaysISO, getTodayISO } from '../src/utils/formatters';
import type { Account, CreditCard, Transaction } from '../src/types/lumen';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

const account: Account = {
  id: 'acc-1',
  name: 'Conta principal',
  institution: 'Nubank',
  kind: 'checking',
  initialBalanceCents: 100_000,
};

const otherAccount: Account = {
  id: 'acc-2',
  name: 'Reserva',
  institution: 'Inter',
  kind: 'savings',
  initialBalanceCents: 50_000,
};

const card: CreditCard = {
  id: 'card-1',
  name: 'Ultravioleta',
  issuer: 'Nubank',
  lastFour: '4821',
  limitCents: 1_500_000,
  closingDay: 28,
  dueDay: 5,
  network: 'Mastercard',
};

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: Math.random().toString(36).slice(2),
    title: 'Lançamento',
    amountCents: 10_000,
    type: 'expense',
    category: 'Outros',
    accountId: account.id,
    date: '2026-12-10',
    status: 'paid',
    ...partial,
  };
}

describe('getAccountBalanceCents', () => {
  test('soma receitas pagas e subtrai despesas pagas do saldo inicial', () => {
    const balance = getAccountBalanceCents(account, [
      tx({ type: 'income', amountCents: 850_000 }),
      tx({ type: 'expense', amountCents: 64_230 }),
    ]);
    expect(balance).toBe(100_000 + 850_000 - 64_230);
  });

  test('ignora lançamentos pendentes', () => {
    const balance = getAccountBalanceCents(account, [
      tx({ type: 'expense', amountCents: 20_000, status: 'pending' }),
      tx({ type: 'income', amountCents: 30_000, status: 'pending' }),
    ]);
    expect(balance).toBe(100_000);
  });

  test('compra no cartão não sai da conta até a fatura ser paga', () => {
    const balance = getAccountBalanceCents(account, [
      tx({ type: 'expense', amountCents: 45_000, cardId: card.id }),
    ]);
    expect(balance).toBe(100_000);
  });

  test('transferência sai da origem e entra no destino', () => {
    const transfer = tx({
      type: 'transfer',
      amountCents: 25_000,
      accountId: account.id,
      targetAccountId: otherAccount.id,
    });
    expect(getAccountBalanceCents(account, [transfer])).toBe(75_000);
    expect(getAccountBalanceCents(otherAccount, [transfer])).toBe(75_000);
  });

  test('ignora lançamentos de outras contas', () => {
    const balance = getAccountBalanceCents(account, [
      tx({ type: 'expense', amountCents: 10_000, accountId: otherAccount.id }),
    ]);
    expect(balance).toBe(100_000);
  });
});

describe('getCardOpenInvoiceCents', () => {
  test('soma apenas despesas pendentes do cartão', () => {
    const invoice = getCardOpenInvoiceCents(
      card,
      [
        tx({ cardId: card.id, amountCents: 12_000, status: 'pending' }),
        tx({ cardId: card.id, amountCents: 8_000, status: 'pending' }),
        tx({ cardId: card.id, amountCents: 99_000, status: 'paid' }),
        tx({ amountCents: 50_000, status: 'pending' }),
      ],
      '2026-12-31'
    );
    expect(invoice).toBe(20_000);
  });

  test('créditos e estornos pendentes abatem a fatura', () => {
    const invoice = getCardOpenInvoiceCents(
      card,
      [
        tx({ cardId: card.id, amountCents: 2_000, status: 'pending' }),
        tx({
          cardId: card.id,
          type: 'income',
          amountCents: 500,
          status: 'pending',
        }),
      ],
      '2026-12-31'
    );
    expect(invoice).toBe(1_500);
  });

  test('compras de meses futuros não entram na fatura aberta', () => {
    const invoice = getCardOpenInvoiceCents(
      card,
      [
        tx({
          cardId: card.id,
          amountCents: 10_000,
          status: 'pending',
          date: '2026-12-10',
        }),
        tx({
          cardId: card.id,
          amountCents: 10_000,
          status: 'pending',
          date: '2027-01-10',
        }),
      ],
      '2026-12-31'
    );
    expect(invoice).toBe(10_000);
  });

  test('fatura nunca fica negativa', () => {
    const invoice = getCardOpenInvoiceCents(
      card,
      [
        tx({
          cardId: card.id,
          type: 'income',
          amountCents: 5_000,
          status: 'pending',
        }),
      ],
      '2026-12-31'
    );
    expect(invoice).toBe(0);
  });
});

describe('getBudgetSpentCents', () => {
  test('soma despesas da categoria dentro do mês', () => {
    const spent = getBudgetSpentCents('Alimentação', '2026-12', [
      tx({ category: 'Alimentação', amountCents: 30_000, date: '2026-12-02' }),
      tx({ category: 'Alimentação', amountCents: 12_500, date: '2026-12-20' }),
      tx({ category: 'Alimentação', amountCents: 77_000, date: '2026-11-20' }),
      tx({ category: 'Transporte', amountCents: 9_000, date: '2026-12-05' }),
      tx({
        category: 'Alimentação',
        type: 'income',
        amountCents: 5_000,
        date: '2026-12-06',
      }),
    ]);
    expect(spent).toBe(42_500);
  });
});

describe('buildCashflowProjection', () => {
  test('começa no saldo atual e desconta pendências, assinatura e fatura', () => {
    const tomorrow = addDaysISO(getTodayISO(), 1);
    const tomorrowDay = Number(tomorrow.split('-')[2]);
    const todayDay = Number(getTodayISO().split('-')[2]);
    const state: LumenState = {
      ...createEmptyState(),
      accounts: [account],
      // Ciclo coerente: compra de hoje fecha hoje e vence amanhã
      // (inclusive na virada de mês: fecha 31, vence 1º do seguinte).
      cards: [{ ...card, closingDay: todayDay, dueDay: tomorrowDay }],
      transactions: [
        tx({
          title: 'Internet',
          amountCents: 11_990,
          status: 'pending',
          date: tomorrow,
        }),
        tx({
          title: 'Compra no cartão',
          amountCents: 40_000,
          status: 'pending',
          cardId: card.id,
          date: getTodayISO(),
        }),
      ],
      subscriptions: [
        {
          id: 'sub-1',
          name: 'Spotify',
          category: 'Assinaturas',
          amountCents: 3_490,
          billingCycle: 'monthly',
          nextBillingDate: tomorrow,
          accountId: account.id,
          status: 'active',
        },
      ],
    };

    const points = buildCashflowProjection(state, 30);
    expect(points).toHaveLength(31);
    expect(must(points[0]).balanceCents).toBe(100_000);
    expect(must(points[1]).date).toBe(tomorrow);
    expect(must(points[1]).balanceCents).toBe(100_000 - 11_990 - 3_490 - 40_000);
    expect(must(points[1]).dayEvents).toContain('Internet');
  });

  test('estado vazio projeta saldo zero em todo o horizonte', () => {
    const points = buildCashflowProjection(createEmptyState(), 60);
    expect(points).toHaveLength(61);
    expect(points.every((p) => p.balanceCents === 0)).toBe(true);
  });
});
