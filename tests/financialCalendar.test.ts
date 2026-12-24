import { describe, expect, test } from 'bun:test';
import { buildFinancialCalendar } from '../src/utils/financialCalendar';
import {
  buildReminders,
  DEFAULT_REMINDER_PREFS,
  projectedBalanceOn,
  simulateProjectedBalance,
} from '../src/utils/reminders';
import type {
  Account,
  CreditCard,
  Subscription,
  Transaction,
} from '../src/types/lumen';

const account: Account = {
  id: 'acc-1',
  name: 'Conta',
  institution: 'Banco',
  kind: 'checking',
  initialBalanceCents: 100000,
};
const card: CreditCard = {
  id: 'card-1',
  name: 'Cartão',
  issuer: 'Banco',
  lastFour: '1234',
  limitCents: 500000,
  closingDay: 5,
  dueDay: 12,
  network: 'Visa',
};
function tx(partial: Partial<Transaction> & Pick<Transaction, 'id'>): Transaction {
  return {
    title: partial.id,
    amountCents: 10000,
    type: 'expense',
    category: 'Moradia',
    accountId: 'acc-1',
    date: '2026-12-10',
    status: 'pending',
    ...partial,
  };
}
const sub: Subscription = {
  id: 'sub-1',
  name: 'Streaming',
  category: 'Assinaturas',
  amountCents: 4990,
  billingCycle: 'monthly',
  nextBillingDate: '2026-12-20',
  accountId: 'acc-1',
  status: 'active',
};

describe('calendário financeiro', () => {
  test('grade do mês com hoje, marcadores e detalhe por dia', () => {
    const calendar = buildFinancialCalendar({
      accounts: [account],
      cards: [card],
      transactions: [
        tx({ id: 'aluguel', title: 'Aluguel', amountCents: 150000, date: '2026-12-10' }),
        tx({ id: 'salario', title: 'Salário', type: 'income', amountCents: 500000, date: '2026-12-15' }),
        // Compra de cartão: item da fatura, não vencimento individual.
        tx({ id: 'compra', title: 'Compra', amountCents: 30000, date: '2026-12-03', accountId: '', cardId: 'card-1' }),
      ],
      subscriptions: [sub],
      monthKey: '2026-12',
      today: '2026-12-10',
    });
    const inMonth = calendar.days.filter((d) => d.inMonth);
    expect(inMonth).toHaveLength(31);
    expect(calendar.days.length % 7).toBe(0);
    const day10 = inMonth.find((d) => d.date === '2026-12-10')!;
    expect(day10.isToday).toBe(true);
    expect(day10.items.map((i) => i.title)).toEqual(['Aluguel']);
    // Fatura atual (fechou dia 5, vence dia 12) com openCents.
    const day12 = inMonth.find((d) => d.date === '2026-12-12')!;
    expect(day12.items).toHaveLength(1);
    expect(day12.items[0]!.kind).toBe('card-invoice');
    expect(day12.items[0]!.amountCents).toBe(-30000);
    const day20 = inMonth.find((d) => d.date === '2026-12-20')!;
    expect(day20.items[0]!.kind).toBe('subscription');
    expect(calendar.totals).toEqual({
      receivableCents: 500000,
      payableCents: 150000,
      invoiceCents: 30000,
      subscriptionCents: 4990,
    });
    // Dia passado sem projeção; hoje em diante com saldo projetado.
    expect(inMonth.find((d) => d.date === '2026-12-09')!.projectedBalanceCents).toBeNull();
    expect(day10.projectedBalanceCents).toBe(100000 - 150000);
  });

  test('assinatura já gerada não conta em dobro', () => {
    const calendar = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [
        tx({ id: 'gerado', title: 'Streaming', amountCents: 4990, date: '2026-12-09' }),
      ],
      subscriptions: [{ ...sub, nextBillingDate: '2026-12-09' }],
      monthKey: '2026-12',
      today: '2026-12-10',
    });
    const all = calendar.days.flatMap((d) => d.items);
    expect(all.filter((i) => i.title === 'Streaming')).toHaveLength(1);
    expect(calendar.overdueItems.map((i) => i.title)).toEqual(['Streaming']);
    const today = calendar.days.find((d) => d.date === '2026-12-10')!;
    expect(today.projectedBalanceCents).toBe(100000 - 4990);
  });

  test('saldo projetado do calendário é o mesmo do lembrete (fonte única)', () => {
    const transactions = [
      tx({ id: 'aluguel', amountCents: 150000, date: '2026-12-10' }),
      tx({ id: 'compra', amountCents: 30000, date: '2026-12-03', accountId: '', cardId: 'card-1' }),
    ];
    const input = {
      accounts: [account],
      cards: [card],
      transactions,
      subscriptions: [sub],
      today: '2026-12-10',
    };
    const simulation = simulateProjectedBalance({
      ...input,
      horizonEnd: '2027-01-09',
    });
    const reminder = buildReminders({
      ...input,
      budgets: [],
      prefs: DEFAULT_REMINDER_PREFS,
    }).find((r) => r.kind === 'negative-projected-balance')!;
    expect(reminder.amountCents).toBe(simulation.worstCents);
    expect(reminder.projectedDate).toBe(simulation.worstDate);

    const calendar = buildFinancialCalendar({ ...input, monthKey: '2026-12' });
    for (const day of calendar.days.filter((d) => d.inMonth && d.date >= input.today)) {
      expect(day.projectedBalanceCents).toBe(
        projectedBalanceOn(simulation, day.date)
      );
    }
  });

  test('mês vazio e sem conta: sem itens e sem projeção', () => {
    const calendar = buildFinancialCalendar({
      accounts: [],
      cards: [],
      transactions: [],
      subscriptions: [],
      monthKey: '2027-02',
      today: '2026-12-10',
    });
    expect(calendar.days.filter((d) => d.inMonth)).toHaveLength(28);
    expect(calendar.days.every((d) => d.items.length === 0)).toBe(true);
    expect(calendar.days.every((d) => d.projectedBalanceCents === null)).toBe(true);
    expect(calendar.hasAccounts).toBe(false);
  });
});
