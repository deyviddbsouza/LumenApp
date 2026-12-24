import { describe, expect, test } from 'bun:test';
import { buildFinancialCalendar } from '../src/utils/financialCalendar';
import {
  getCardInvoiceCharges,
  getCardInvoiceSummary,
} from '../src/utils/cardInvoiceCycle';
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
        tx({
          id: 'gerado',
          title: 'Streaming',
          amountCents: 4990,
          date: '2026-12-09',
          recurrenceSourceId: 'sub-1',
          recurrenceOccurrenceDate: '2026-12-09',
        }),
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

describe('calendário financeiro — regressões da auditoria', () => {
  const cardTx = (id: string, date: string, amountCents: number) =>
    tx({ id, date, amountCents, accountId: '', cardId: 'card-1' });

  test('próxima fatura aparece no mês dela e debita na projeção', () => {
    const transactions = [
      cardTx('dez', '2026-12-03', 20000),
      cardTx('jan', '2026-12-20', 30000),
    ];
    const january = buildFinancialCalendar({
      accounts: [account],
      cards: [card],
      transactions,
      subscriptions: [],
      monthKey: '2027-01',
      today: '2026-12-24',
    });
    const day12 = january.days.find((d) => d.date === '2027-01-12')!;
    expect(day12.items).toHaveLength(1);
    expect(day12.items[0]!.kind).toBe('card-invoice');
    expect(day12.items[0]!.amountCents).toBe(-30000);
    expect(day12.items[0]!.detail).toBe('Próxima fatura');
    expect(january.totals.invoiceCents).toBe(30000);
    // Atual vencida (12/dez) debita hoje; próxima debita 12/jan.
    expect(
      january.days.find((d) => d.date === '2027-01-31')!
        .projectedBalanceCents
    ).toBe(100000 - 20000 - 30000);
    expect(january.overdueItems.map((i) => i.date)).toEqual(['2026-12-12']);
    // Cobranças somam o comprometido e a atual é o openCents.
    const charges = getCardInvoiceCharges(card, transactions, '2026-12-24');
    const summary = getCardInvoiceSummary(card, transactions, '2026-12-24');
    expect(charges.reduce((sum, c) => sum + c.amountCents, 0)).toBe(
      summary.committedCents
    );
    expect(charges.find((c) => c.isCurrent)!.amountCents).toBe(
      summary.openCents
    );
  });

  test('parcela futura de cartão aparece no mês do vencimento dela', () => {
    const january = buildFinancialCalendar({
      accounts: [account],
      cards: [card],
      transactions: [cardTx('parcela', '2027-01-20', 15000)],
      subscriptions: [],
      monthKey: '2027-02',
      today: '2026-12-24',
    });
    const due = january.days.find((d) => d.date === '2027-02-12')!;
    expect(due.items[0]!.amountCents).toBe(-15000);
    expect(january.totals.invoiceCents).toBe(15000);
  });

  test('fatura vencida de mês anterior entra nos vencidos', () => {
    const december = buildFinancialCalendar({
      accounts: [account],
      cards: [card],
      transactions: [cardTx('nov', '2026-11-03', 20000)],
      subscriptions: [],
      monthKey: '2026-12',
      today: '2026-12-24',
    });
    expect(december.overdueItems).toHaveLength(1);
    expect(december.overdueItems[0]!.kind).toBe('card-invoice');
    expect(december.overdueItems[0]!.date).toBe('2026-11-12');
    expect(december.totals.invoiceCents).toBe(0);
  });

  test('cartão legado só no mês do vencimento relevante, projeção na mesma data', () => {
    const legacy: CreditCard = { ...card, closingDay: 0, dueDay: 12 };
    const transactions = [cardTx('compra', '2026-12-03', 30000)];
    const base = {
      accounts: [account],
      cards: [legacy],
      transactions,
      subscriptions: [],
      today: '2026-12-24',
    };
    const december = buildFinancialCalendar({ ...base, monthKey: '2026-12' });
    const day12 = december.days.find((d) => d.date === '2026-12-12')!;
    expect(day12.items[0]!.amountCents).toBe(-30000);
    expect(day12.items[0]!.overdue).toBe(true);
    // Vencida debita hoje na projeção (não no dia 12 de outro mês).
    expect(
      december.days.find((d) => d.date === '2026-12-24')!
        .projectedBalanceCents
    ).toBe(100000 - 30000);
    for (const monthKey of ['2027-01', '2027-03']) {
      const other = buildFinancialCalendar({ ...base, monthKey });
      expect(
        other.days.flatMap((d) => d.items).filter((i) => i.kind === 'card-invoice')
      ).toHaveLength(0);
      expect(other.totals.invoiceCents).toBe(0);
    }
  });

  test('assinatura mensal expande para fevereiro (grade e projeção)', () => {
    const february = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [],
      subscriptions: [{ ...sub, nextBillingDate: '2027-01-05' }],
      monthKey: '2027-02',
      today: '2026-12-24',
    });
    const day5 = february.days.find((d) => d.date === '2027-02-05')!;
    expect(day5.items[0]!.kind).toBe('subscription');
    expect(february.totals.subscriptionCents).toBe(4990);
    // Janeiro e fevereiro debitam na projeção.
    expect(
      february.days.find((d) => d.date === '2027-02-28')!
        .projectedBalanceCents
    ).toBe(100000 - 4990 * 2);
  });

  test('assinatura com âncora 31 expande sem grudar no clamp', () => {
    const march = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [],
      subscriptions: [
        {
          ...sub,
          billingCycle: 'monthly',
          billingDay: 31,
          nextBillingDate: '2027-01-31',
        },
      ],
      monthKey: '2027-03',
      today: '2026-12-24',
    });
    expect(
      march.days.find((d) => d.date === '2027-03-31')!.items
    ).toHaveLength(1);
    const february = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [],
      subscriptions: [
        {
          ...sub,
          billingCycle: 'monthly',
          billingDay: 31,
          nextBillingDate: '2027-01-31',
        },
      ],
      monthKey: '2027-02',
      today: '2026-12-24',
    });
    expect(
      february.days.find((d) => d.date === '2027-02-28')!.items
    ).toHaveLength(1);
  });

  test('assinatura no cartão entra na projeção no vencimento do ciclo', () => {
    const cardSub: Subscription = {
      ...sub,
      accountId: undefined,
      cardId: 'card-1',
      nextBillingDate: '2026-12-28',
    };
    const january = buildFinancialCalendar({
      accounts: [account],
      cards: [card],
      transactions: [],
      subscriptions: [cardSub],
      monthKey: '2027-01',
      today: '2026-12-24',
    });
    // Cobrança 28/dez cai no ciclo que fecha 05/jan e vence 12/jan.
    expect(
      january.days.find((d) => d.date === '2027-01-11')!
        .projectedBalanceCents
    ).toBe(100000);
    expect(
      january.days.find((d) => d.date === '2027-01-12')!
        .projectedBalanceCents
    ).toBe(100000 - 4990);
    const december = buildFinancialCalendar({
      accounts: [account],
      cards: [card],
      transactions: [],
      subscriptions: [cardSub],
      monthKey: '2026-12',
      today: '2026-12-24',
    });
    expect(
      december.days.find((d) => d.date === '2026-12-28')!.items[0]!.kind
    ).toBe('subscription');
    expect(
      december.days.find((d) => d.date === '2026-12-31')!
        .projectedBalanceCents
    ).toBe(100000);
  });

  test('recorrente raiz expande para os meses seguintes', () => {
    const february = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [
        tx({
          id: 'salario',
          title: 'Salário',
          type: 'income',
          amountCents: 500000,
          date: '2026-12-10',
          status: 'paid',
          isRecurring: true,
        }),
      ],
      subscriptions: [],
      monthKey: '2027-02',
      today: '2026-12-24',
    });
    const day10 = february.days.find((d) => d.date === '2027-02-10')!;
    expect(day10.items[0]!.title).toBe('Salário');
    expect(day10.items[0]!.amountCents).toBe(500000);
    expect(february.totals.receivableCents).toBe(500000);
    expect(
      february.days.find((d) => d.date === '2027-02-28')!
        .projectedBalanceCents
    ).toBe(100000 + 500000 + 500000 * 2);
  });

  test('assinatura vencida sem pendente gerado aparece nos vencidos', () => {
    const december = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [],
      subscriptions: [{ ...sub, nextBillingDate: '2026-12-09' }],
      monthKey: '2026-12',
      today: '2026-12-24',
    });
    expect(december.overdueItems.map((i) => i.title)).toEqual(['Streaming']);
    expect(
      december.days.find((d) => d.date === '2026-12-24')!
        .projectedBalanceCents
    ).toBe(100000 - 4990);
  });

  test('split agrupado num item só com a soma', () => {
    const december = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [
        tx({ id: 'p1', title: 'Mercado', amountCents: 6000, date: '2026-12-15', splitGroupId: 'split-1', category: 'Alimentação' }),
        tx({ id: 'p2', title: 'Mercado', amountCents: 4000, date: '2026-12-15', splitGroupId: 'split-1', category: 'Casa' }),
      ],
      subscriptions: [],
      monthKey: '2026-12',
      today: '2026-12-10',
    });
    const day15 = december.days.find((d) => d.date === '2026-12-15')!;
    expect(day15.items).toHaveLength(1);
    expect(day15.items[0]!.amountCents).toBe(-10000);
    expect(day15.items[0]!.detail).toContain('dividido em 2 categorias');
    expect(december.totals.payableCents).toBe(10000);
  });

  test('pendência órfã não debita a projeção', () => {
    const december = buildFinancialCalendar({
      accounts: [account],
      cards: [],
      transactions: [
        tx({ id: 'orfa', amountCents: 70000, date: '2026-12-20', accountId: 'conta-sumiu' }),
      ],
      subscriptions: [],
      monthKey: '2026-12',
      today: '2026-12-10',
    });
    expect(
      december.days.find((d) => d.date === '2026-12-31')!
        .projectedBalanceCents
    ).toBe(100000);
  });

  test('assinatura anual expande ano a ano, sem mensal inventada', () => {
    const base = {
      accounts: [account],
      cards: [],
      transactions: [],
      subscriptions: [
        { ...sub, billingCycle: 'yearly' as const, nextBillingDate: '2027-01-05' },
      ],
      today: '2026-12-24',
    };
    const feb = buildFinancialCalendar({ ...base, monthKey: '2027-02' });
    expect(feb.days.flatMap((d) => d.items)).toHaveLength(0);
    const nextJan = buildFinancialCalendar({ ...base, monthKey: '2028-01' });
    expect(
      nextJan.days.find((d) => d.date === '2028-01-05')!.items
    ).toHaveLength(1);
  });
});
