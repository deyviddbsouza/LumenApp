import { describe, expect, test } from 'bun:test';
import {
  buildReminders,
  DEFAULT_REMINDER_PREFS,
  diffDaysISO,
  dueDateInMonth,
  parseReminderPrefs,
  type ReminderInput,
} from '../src/utils/reminders';
import type { Budget, CreditCard, Transaction } from '../src/types/lumen';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

function card(partial: Partial<CreditCard>): CreditCard {
  return {
    id: 'card-1',
    name: 'Ultravioleta',
    issuer: 'Nubank',
    lastFour: '1234',
    limitCents: 500_000,
    closingDay: 3,
    dueDay: 10,
    network: 'Mastercard',
    ...partial,
  };
}

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    title: 'Lançamento',
    amountCents: 10_000,
    type: 'expense',
    category: 'Outros',
    accountId: 'acc-1',
    date: '2026-12-05',
    status: 'pending',
    ...partial,
  };
}

function budget(partial: Partial<Budget>): Budget {
  return { id: 'bud-1', category: 'Alimentação', limitCents: 100_000, ...partial };
}

function input(partial: Partial<ReminderInput>): ReminderInput {
  return {
    cards: [],
    transactions: [],
    budgets: [],
    prefs: { ...DEFAULT_REMINDER_PREFS },
    today: '2026-12-14',
    ...partial,
  };
}

describe('datas civis', () => {
  test('diffDaysISO cruza mês e ano sem fuso', () => {
    expect(diffDaysISO('2026-12-30', '2027-01-02')).toBe(3);
    expect(diffDaysISO('2026-12-14', '2026-12-14')).toBe(0);
    expect(diffDaysISO('2026-12-14', '2026-12-10')).toBe(-4);
  });

  test('dueDateInMonth limita o dia ao fim do mês', () => {
    expect(dueDateInMonth(2027, 2, 31)).toBe('2027-02-28');
    expect(dueDateInMonth(2026, 12, 10)).toBe('2026-12-10');
  });
});

describe('fatura vencendo', () => {
  const purchase = tx({ id: 'p1', cardId: 'card-1', amountCents: 45_678 });

  test('avisa 3 dias antes com o valor da fatura aberta', () => {
    const r = must(
      buildReminders(
        input({ cards: [card({ closingDay: 10, dueDay: 17 })], transactions: [purchase] })
      )[0],
      'lembrete esperado'
    );
    expect(r.kind).toBe('card-due');
    expect(r.daysUntilDue).toBe(3);
    expect(r.amountCents).toBe(45_678);
    expect(r.severity).toBe('warning');
    expect(r.target).toBe('accounts');
  });

  test('não avisa com 4 dias de antecedência', () => {
    expect(
      buildReminders(
        input({ cards: [card({ closingDay: 10, dueDay: 18 })], transactions: [purchase] })
      )
    ).toHaveLength(0);
  });

  test('no dia do vencimento é perigo', () => {
    const r = must(
      buildReminders(
        input({ cards: [card({ closingDay: 7, dueDay: 14 })], transactions: [purchase] })
      )[0],
      'lembrete esperado'
    );
    expect(r.daysUntilDue).toBe(0);
    expect(r.severity).toBe('danger');
  });

  test('fatura vencida com saldo lançado até o vencimento', () => {
    const r = must(
      buildReminders(
        input({ cards: [card({ closingDay: 7, dueDay: 10 })], transactions: [purchase] })
      )[0],
      'lembrete esperado'
    );
    expect(r.daysUntilDue).toBe(-4);
    expect(r.severity).toBe('danger');
    expect(r.amountCents).toBe(45_678);
  });

  test('compra depois do vencimento não vira fatura vencida', () => {
    const afterDue = tx({
      id: 'p2',
      cardId: 'card-1',
      date: '2026-12-12',
      amountCents: 20_000,
    });
    expect(
      buildReminders(
        input({ cards: [card({ dueDay: 10 })], transactions: [afterDue] })
      )
    ).toHaveLength(0);
  });

  test('sem fatura aberta não avisa; crédito abate o valor', () => {
    expect(buildReminders(input({ cards: [card({ closingDay: 8, dueDay: 15 })] }))).toHaveLength(0);
    const refund = tx({
      id: 'p3',
      cardId: 'card-1',
      type: 'income',
      amountCents: 5_678,
    });
    const r = must(
      buildReminders(
        input({
          cards: [card({ closingDay: 8, dueDay: 15 })],
          transactions: [purchase, refund],
        })
      )[0],
      'lembrete esperado'
    );
    expect(r.amountCents).toBe(40_000);
  });

  test('vencimento no mês seguinte dentro de 3 dias (virada de mês)', () => {
    const r = must(
      buildReminders(
        input({
          today: '2026-12-30',
          cards: [card({ closingDay: 25, dueDay: 2 })],
          transactions: [tx({ id: 'p4', cardId: 'card-1', date: '2026-12-20' })],
        })
      )[0],
      'lembrete esperado'
    );
    expect(r.dueDate).toBe('2027-01-02');
    expect(r.daysUntilDue).toBe(3);
  });

  test('parcela futura não entra na fatura', () => {
    const future = tx({ id: 'p5', cardId: 'card-1', date: '2027-01-05' });
    expect(
      buildReminders(
        input({ cards: [card({ dueDay: 15 })], transactions: [future] })
      )
    ).toHaveLength(0);
  });
});

describe('pendente vencido', () => {
  test('agrupa vencidos com contagem, total em centavos e mais antigo', () => {
    const r = must(
      buildReminders(
        input({
          transactions: [
            tx({ id: 'a', title: 'Aluguel', amountCents: 150_000, date: '2026-12-10' }),
            tx({ id: 'b', title: 'Luz', amountCents: 12_345, date: '2026-12-01' }),
          ],
        })
      )[0],
      'lembrete esperado'
    );
    expect(r.kind).toBe('overdue-pending');
    expect(r.count).toBe(2);
    expect(r.amountCents).toBe(162_345);
    expect(r.oldestDate).toBe('2026-12-01');
    expect(r.target).toBe('transactions');
  });

  test('um único vencido mostra o título', () => {
    const r = must(
      buildReminders(
        input({ transactions: [tx({ title: 'Aluguel', date: '2026-12-13' })] })
      )[0],
      'lembrete esperado'
    );
    expect(r.singleTitle).toBe('Aluguel');
  });

  test('hoje, futuro, pago e item de cartão não são vencidos', () => {
    expect(
      buildReminders(
        input({
          transactions: [
            tx({ id: 'a', date: '2026-12-14' }),
            tx({ id: 'b', date: '2026-12-20' }),
            tx({ id: 'c', date: '2026-12-01', status: 'paid' }),
            tx({ id: 'd', date: '2026-12-01', cardId: 'card-1' }),
          ],
        })
      )
    ).toHaveLength(0);
  });
});

describe('orçamento no limite', () => {
  const spend = (amountCents: number, date = '2026-12-05') =>
    tx({ category: 'Alimentação', amountCents, date, status: 'paid' });

  test('79% não avisa, 80% avisa como atenção', () => {
    expect(
      buildReminders(input({ budgets: [budget({})], transactions: [spend(79_999)] }))
    ).toHaveLength(0);
    const r = must(
      buildReminders(
        input({ budgets: [budget({})], transactions: [spend(80_000)] })
      )[0],
      'lembrete esperado'
    );
    expect(r.kind).toBe('budget-limit');
    expect(r.percent).toBe(80);
    expect(r.severity).toBe('warning');
    expect(r.target).toBe('budgets');
  });

  test('100% ou mais é perigo, com percentual acima de 100', () => {
    const r = must(
      buildReminders(
        input({ budgets: [budget({})], transactions: [spend(125_000)] })
      )[0],
      'lembrete esperado'
    );
    expect(r.percent).toBe(125);
    expect(r.severity).toBe('danger');
    expect(r.amountCents).toBe(125_000);
    expect(r.limitCents).toBe(100_000);
  });

  test('só conta gasto do mês atual e da categoria', () => {
    expect(
      buildReminders(
        input({
          budgets: [budget({})],
          transactions: [
            spend(90_000, '2026-11-30'),
            tx({ category: 'Lazer', amountCents: 90_000, status: 'paid' }),
          ],
        })
      )
    ).toHaveLength(0);
  });

  test('limite zerado não gera aviso nem divisão por zero', () => {
    expect(
      buildReminders(
        input({ budgets: [budget({ limitCents: 0 })], transactions: [spend(1)] })
      )
    ).toHaveLength(0);
  });
});

describe('preferências e ordem', () => {
  test('tipo desligado some; os outros continuam', () => {
    const reminders = buildReminders(
      input({
        cards: [card({ dueDay: 15 })],
        transactions: [
          tx({ id: 'p', cardId: 'card-1' }),
          tx({ id: 'a', date: '2026-12-01' }),
        ],
        prefs: { ...DEFAULT_REMINDER_PREFS, 'card-due': false },
      })
    );
    expect(reminders.map((r) => r.kind)).toEqual(['overdue-pending']);
  });

  test('perigo vem antes de atenção', () => {
    const reminders = buildReminders(
      input({
        budgets: [budget({})],
        transactions: [
          tx({ id: 'a', date: '2026-12-01' }),
          tx({
            id: 's',
            category: 'Alimentação',
            amountCents: 80_000,
            status: 'paid',
          }),
        ],
      })
    );
    expect(reminders.map((r) => r.kind)).toEqual([
      'overdue-pending',
      'budget-limit',
    ]);
  });

  test('parseReminderPrefs tolera lixo e respeita desligados', () => {
    expect(parseReminderPrefs(null)).toEqual(DEFAULT_REMINDER_PREFS);
    expect(parseReminderPrefs('não é json')).toEqual(DEFAULT_REMINDER_PREFS);
    expect(parseReminderPrefs('{"card-due":false}')).toEqual({
      'card-due': false,
      'overdue-pending': true,
      'budget-limit': true,
      'goal-overdue': true,
      'subscription-renewal': true,
      'negative-projected-balance': true,
      'card-limit': true,
    });
  });
});
