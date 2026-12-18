import { describe, expect, test } from 'bun:test';
import {
  cardInvoiceCycleForDate,
  getCardInvoiceSummary,
} from '../src/utils/cardInvoiceCycle';
import {
  getCardFutureInstallments,
  getCardOpenInvoiceCents,
} from '../src/data/lumenRepository';
import { buildReminders, DEFAULT_REMINDER_PREFS } from '../src/utils/reminders';
import type { CreditCard, Transaction } from '../src/types/lumen';
import {
  createTestDb,
  makeAccount,
  makeCard,
  makeTx,
  must,
  seedUser,
} from './priority/helpers.ts';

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

let seq = 0;
function tx(partial: Partial<Transaction>): Transaction {
  seq += 1;
  return {
    id: `tx-${seq}`,
    title: 'Compra',
    amountCents: 10_000,
    type: 'expense',
    category: 'Outros',
    accountId: '',
    cardId: card.id,
    date: '2026-12-05',
    status: 'pending',
    ...partial,
  };
}

describe('ciclo de fatura — atribuição pela data', () => {
  test('fechamento inclusivo: no dia fecha nesta, no seguinte é a próxima', () => {
    expect(cardInvoiceCycleForDate(10, 17, '2026-12-10')).toEqual({
      periodStartDate: '2026-11-11',
      closingDate: '2026-12-10',
      dueDate: '2026-12-17',
    });
    expect(cardInvoiceCycleForDate(10, 17, '2026-12-11')).toEqual({
      periodStartDate: '2026-12-11',
      closingDate: '2027-01-10',
      dueDate: '2027-01-17',
    });
  });

  test('fecha 28 vence 5: vencimento no mês seguinte, com virada de ano', () => {
    expect(cardInvoiceCycleForDate(28, 5, '2026-12-20')).toEqual({
      periodStartDate: '2026-11-29',
      closingDate: '2026-12-28',
      dueDate: '2027-01-05',
    });
    // Compra depois do fechamento de dezembro: fatura de janeiro.
    expect(cardInvoiceCycleForDate(28, 5, '2026-12-29')?.dueDate).toBe(
      '2027-02-05'
    );
  });

  test('fecha 5 vence 12: vencimento no mesmo mês', () => {
    expect(cardInvoiceCycleForDate(5, 12, '2026-12-03')).toEqual({
      periodStartDate: '2026-11-06',
      closingDate: '2026-12-05',
      dueDate: '2026-12-12',
    });
    expect(cardInvoiceCycleForDate(5, 12, '2026-12-06')?.closingDate).toBe(
      '2027-01-05'
    );
  });

  test('meses curtos: fechamento 31 fecha 28/29 em fevereiro e volta a 31', () => {
    expect(cardInvoiceCycleForDate(31, 7, '2027-02-28')).toEqual({
      periodStartDate: '2027-02-01',
      closingDate: '2027-02-28',
      dueDate: '2027-03-07',
    });
    expect(cardInvoiceCycleForDate(31, 7, '2028-02-29')?.closingDate).toBe(
      '2028-02-29'
    );
    // 1º de março já é o ciclo que fecha 31/03 (não gruda no 28).
    expect(cardInvoiceCycleForDate(31, 7, '2027-03-01')).toEqual({
      periodStartDate: '2027-03-01',
      closingDate: '2027-03-31',
      dueDate: '2027-04-07',
    });
  });

  test('vencimento com clamp e dia igual ao fechamento vai pro mês seguinte', () => {
    expect(cardInvoiceCycleForDate(25, 31, '2027-02-20')?.dueDate).toBe(
      '2027-02-28'
    );
    expect(cardInvoiceCycleForDate(10, 10, '2026-12-05')?.dueDate).toBe(
      '2027-01-10'
    );
  });

  test('dias ou data inválidos retornam null', () => {
    expect(cardInvoiceCycleForDate(0, 17, '2026-12-05')).toBeNull();
    expect(cardInvoiceCycleForDate(10, 32, '2026-12-05')).toBeNull();
    expect(cardInvoiceCycleForDate(10, 17, '2026-02-30')).toBeNull();
    expect(cardInvoiceCycleForDate(10, 17, 'lixo')).toBeNull();
  });
});

describe('ciclo de fatura — resumo atual/próximas/comprometido', () => {
  test('compra depois do fechamento vai para próximas, não para a atual', () => {
    const rows = [
      tx({ date: '2026-12-09', amountCents: 40_000 }), // fecha 10/12
      tx({ date: '2026-12-11', amountCents: 25_000 }), // próxima
    ];
    const summary = getCardInvoiceSummary(card, rows, '2026-12-12');
    expect(summary.openCents).toBe(40_000);
    expect(summary.cycle?.closingDate).toBe('2026-12-10');
    expect(summary.cycle?.dueDate).toBe('2026-12-17');
    expect(summary.nextCents).toBe(25_000);
    expect(summary.nextCount).toBe(1);
    expect(summary.committedCents).toBe(65_000);
    expect(getCardOpenInvoiceCents(card, rows, '2026-12-12')).toBe(40_000);
    expect(getCardFutureInstallments(card, rows, '2026-12-12')).toEqual({
      totalCents: 25_000,
      count: 1,
    });
  });

  test('fatura vencida continua sendo a atual; ciclo seguinte fica nas próximas', () => {
    const rows = [
      tx({ date: '2026-11-20', amountCents: 30_000 }), // fecha 10/12? não: 20/11 fecha 10/12
      tx({ date: '2026-12-15', amountCents: 12_000 }), // fecha 10/01
    ];
    const summary = getCardInvoiceSummary(card, rows, '2026-12-20');
    expect(summary.openCents).toBe(30_000);
    expect(summary.cycle?.dueDate).toBe('2026-12-17');
    expect(summary.nextCents).toBe(12_000);
  });

  test('crédito do ciclo seguinte não abate fatura já fechada; crédito anterior abate', () => {
    const laterCredit = getCardInvoiceSummary(
      card,
      [
        tx({ date: '2026-12-09', amountCents: 40_000 }),
        tx({ date: '2026-12-12', type: 'income', amountCents: 15_000 }),
      ],
      '2026-12-12'
    );
    expect(laterCredit.openCents).toBe(40_000);
    expect(laterCredit.nextCents).toBe(0);
    expect(laterCredit.committedCents).toBe(40_000);

    const earlierCredit = getCardInvoiceSummary(
      card,
      [
        tx({ date: '2026-11-09', type: 'income', amountCents: 15_000 }),
        tx({ date: '2026-12-09', amountCents: 40_000 }),
      ],
      '2026-12-12'
    );
    expect(earlierCredit.openCents).toBe(25_000);
    expect(earlierCredit.cycle?.closingDate).toBe('2026-12-10');
  });

  test('parcela futura de ciclo distante fica nas próximas; comprometido soma tudo', () => {
    const rows = [
      tx({ date: '2026-12-15', amountCents: 30_000, installmentCurrent: 3, installmentTotal: 12 }),
      tx({ date: '2027-01-15', amountCents: 30_000, installmentCurrent: 4, installmentTotal: 12 }),
      tx({ date: '2027-02-15', amountCents: 30_000, installmentCurrent: 5, installmentTotal: 12 }),
    ];
    const summary = getCardInvoiceSummary(card, rows, '2026-12-15');
    // Parcela de 15/12 fecha 10/01: é a fatura atual em formação.
    expect(summary.openCents).toBe(30_000);
    expect(summary.cycle?.dueDate).toBe('2027-01-17');
    expect(summary.nextCents).toBe(60_000);
    expect(summary.nextCount).toBe(2);
    expect(summary.committedCents).toBe(90_000);
  });

  test('só parcela com data futura: sem fatura atual, tudo nas próximas', () => {
    const summary = getCardInvoiceSummary(
      card,
      [tx({ date: '2027-01-15', amountCents: 30_000 })],
      '2026-12-15'
    );
    expect(summary.openCents).toBe(0);
    expect(summary.cycle).toBeNull();
    expect(summary.nextCents).toBe(30_000);
    expect(summary.hasSettleExpense).toBe(false);
  });

  test('sem dias válidos: fallback antigo (pendentes até a referência)', () => {
    const legacy = { ...card, closingDay: 0, dueDay: 0 };
    const rows = [
      tx({ date: '2026-12-11', amountCents: 25_000 }),
      tx({ date: '2027-01-11', amountCents: 10_000 }),
    ];
    const summary = getCardInvoiceSummary(legacy, rows, '2026-12-12');
    expect(summary.isCycleBased).toBe(false);
    expect(summary.openCents).toBe(25_000);
    expect(summary.nextCents).toBe(10_000);
  });
});

describe('ciclo de fatura — aviso pelo vencimento do ciclo', () => {
  test('compra após o fechamento não infla o aviso da fatura que vence', () => {
    const reminders = buildReminders({
      cards: [card],
      transactions: [
        tx({ date: '2026-12-09', amountCents: 40_000 }),
        tx({ date: '2026-12-11', amountCents: 25_000 }),
      ],
      budgets: [],
      prefs: { ...DEFAULT_REMINDER_PREFS },
      today: '2026-12-14',
    });
    const reminder = must(reminders[0]);
    expect(reminder.kind).toBe('card-due');
    expect(reminder.amountCents).toBe(40_000);
    expect(reminder.dueDate).toBe('2026-12-17');
    expect(reminder.daysUntilDue).toBe(3);
  });

  test('só compra do ciclo seguinte: sem aviso de vencimento próximo', () => {
    const reminders = buildReminders({
      cards: [card],
      transactions: [tx({ date: '2026-12-11', amountCents: 25_000 })],
      budgets: [],
      prefs: { ...DEFAULT_REMINDER_PREFS },
      today: '2026-12-14',
    });
    expect(reminders).toHaveLength(0);
  });
});

describe('ciclo de fatura — pagamento baixa só o ciclo atual (banco local)', () => {
  test('paga a fatura fechada e deixa a compra pós-fechamento pendente', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Ciclo');
    const account = makeAccount({ initialBalanceCents: 200_000 });
    await db.upsertAccount(uid, account, false);
    const crd = makeCard({ closingDay: 10, dueDay: 17 });
    await db.upsertCard(uid, crd, false);

    const beforeClosing = makeTx({
      accountId: account.id, cardId: crd.id, status: 'pending',
      amountCents: 40_000, date: '2026-12-09', title: 'Antes do fechamento',
    });
    const afterClosing = makeTx({
      accountId: account.id, cardId: crd.id, status: 'pending',
      amountCents: 25_000, date: '2026-12-11', title: 'Depois do fechamento',
    });
    const laterCredit = makeTx({
      accountId: account.id, cardId: crd.id, status: 'pending',
      type: 'income', amountCents: 5_000, date: '2026-12-12', title: 'Estorno próximo ciclo',
    });
    for (const row of [beforeClosing, afterClosing, laterCredit]) {
      await db.upsertTransaction(uid, row, false);
    }

    const payment = await db.payCardInvoice(uid, crd.id, account.id, '2026-12-12');
    expect(payment.amountCents).toBe(40_000);

    const data = await db.getUserData(uid);
    const byId = new Map(data.transactions.map((t) => [t.id, t]));
    expect(must(byId.get(beforeClosing.id)).status).toBe('paid');
    expect(must(byId.get(afterClosing.id)).status).toBe('pending');
    expect(must(byId.get(laterCredit.id)).status).toBe('pending');

    // Agora a fatura atual é o ciclo seguinte, líquido do estorno dele.
    const summary = getCardInvoiceSummary(
      { ...crd },
      data.transactions,
      '2026-12-12'
    );
    expect(summary.openCents).toBe(20_000);
    expect(summary.cycle?.dueDate).toBe('2027-01-17');
  });
});
