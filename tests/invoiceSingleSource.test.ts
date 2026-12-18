import { describe, expect, test } from 'bun:test';
import { getCardInvoiceSummary } from '../src/utils/cardInvoiceCycle';
import {
  getCardFutureInstallments,
  getCardOpenInvoiceCents,
} from '../src/data/lumenRepository';
import { buildReminders, DEFAULT_REMINDER_PREFS } from '../src/utils/reminders';
import { resolveClientTodayISO } from '../server/http.ts';
import type { CreditCard, Transaction } from '../src/types/lumen';
import {
  createTestDb,
  makeAccount,
  makeCard,
  makeTx,
  must,
  seedUser,
} from './priority/helpers.ts';

/**
 * Guarda da fatura única: card (dashboard/Contas), aviso de
 * vencimento e cobrança no servidor mostram/cobram o MESMO valor,
 * derivado de getCardInvoiceSummary com o mesmo "hoje" — inclusive
 * no fallback legado, onde o aviso já somou até o fim do mês
 * (R$ 1.300 no aviso × R$ 800 no card) e contava excluído.
 */

const TODAY = '2026-12-14';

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
    date: '2026-12-09',
    status: 'pending',
    ...partial,
  };
}

describe('fatura única — card, aviso e cobrança concordam', () => {
  const rows = [
    tx({ date: '2026-12-09', amountCents: 80_000, title: 'Antes do fechamento' }),
    tx({ date: '2026-12-08', type: 'income', amountCents: 5_000, title: 'Estorno do ciclo' }),
    tx({ date: '2026-12-11', amountCents: 50_000, title: 'Depois do fechamento' }),
    tx({
      date: '2027-01-11',
      amountCents: 30_000,
      title: 'Parcela futura',
      installmentCurrent: 2,
      installmentTotal: 12,
    }),
    tx({
      date: '2026-12-09',
      amountCents: 99_000,
      title: 'Excluída',
      deletedAt: '2026-12-10T00:00:00.000Z',
    }),
  ];
  // Fatura atual: 800 − 50 de estorno = R$ 750. Próximas: 500 + 300.
  const EXPECTED_OPEN = 75_000;

  test('resumo, card e próximas derivam da mesma função', () => {
    const summary = getCardInvoiceSummary(card, rows, TODAY);
    expect(summary.openCents).toBe(EXPECTED_OPEN);
    expect(summary.cycle?.dueDate).toBe('2026-12-17');
    expect(summary.nextCents).toBe(80_000);
    expect(summary.committedCents).toBe(EXPECTED_OPEN + 80_000);
    expect(getCardOpenInvoiceCents(card, rows, TODAY)).toBe(EXPECTED_OPEN);
    expect(getCardFutureInstallments(card, rows, TODAY).totalCents).toBe(80_000);
  });

  test('aviso de vencimento mostra o mesmo valor e vencimento do card', () => {
    const reminders = buildReminders({
      cards: [card],
      transactions: rows,
      budgets: [],
      prefs: { ...DEFAULT_REMINDER_PREFS },
      today: TODAY,
    });
    const reminder = must(reminders[0]);
    expect(reminder.kind).toBe('card-due');
    expect(reminder.amountCents).toBe(EXPECTED_OPEN);
    expect(reminder.dueDate).toBe('2026-12-17');
    expect(reminder.daysUntilDue).toBe(3);
  });

  test('cobrança no servidor é o valor exibido; próximas ficam pendentes', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Fatura única');
    const account = makeAccount({ initialBalanceCents: 500_000 });
    await db.upsertAccount(uid, account, false);
    const crd = makeCard({ closingDay: 10, dueDay: 17 });
    await db.upsertCard(uid, crd, false);
    const seeded = rows.map((row) =>
      makeTx({ ...row, id: `seed-${row.id}`, accountId: account.id, cardId: crd.id })
    );
    for (const row of seeded) await db.upsertTransaction(uid, row, false);

    const payment = await db.payCardInvoice(uid, crd.id, account.id, TODAY);
    expect(payment.amountCents).toBe(EXPECTED_OPEN);

    const data = await db.getUserData(uid);
    const byTitle = new Map(data.transactions.map((t) => [t.title, t]));
    expect(must(byTitle.get('Antes do fechamento')).status).toBe('paid');
    expect(must(byTitle.get('Estorno do ciclo')).status).toBe('paid');
    expect(must(byTitle.get('Depois do fechamento')).status).toBe('pending');
    expect(must(byTitle.get('Parcela futura')).status).toBe('pending');
  });
});

describe('fatura única — fallback legado sem dias de ciclo', () => {
  // closingDay inválido: card soma pendentes até hoje (R$ 800);
  // o aviso antigo somava até o fim do mês (R$ 1.300) e contava a
  // excluída. Agora os três caminhos mostram R$ 800.
  const legacy: CreditCard = { ...card, closingDay: 0, dueDay: 17 };
  const rows = [
    tx({ date: '2026-12-09', amountCents: 80_000, title: 'Compra' }),
    tx({ date: '2026-12-20', amountCents: 50_000, title: 'Futura no mês' }),
    tx({
      date: '2026-12-09',
      amountCents: 99_000,
      title: 'Excluída',
      deletedAt: '2026-12-10T00:00:00.000Z',
    }),
  ];

  test('card e aviso mostram R$ 800, não R$ 1.300', () => {
    expect(getCardOpenInvoiceCents(legacy, rows, TODAY)).toBe(80_000);
    const reminders = buildReminders({
      cards: [legacy],
      transactions: rows,
      budgets: [],
      prefs: { ...DEFAULT_REMINDER_PREFS },
      today: TODAY,
    });
    const reminder = must(reminders[0]);
    expect(reminder.kind).toBe('card-due');
    expect(reminder.amountCents).toBe(80_000);
    expect(reminder.dueDate).toBe('2026-12-17');
  });

  test('cobrança do legado também é R$ 800', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Legado');
    const account = makeAccount({ initialBalanceCents: 500_000 });
    await db.upsertAccount(uid, account, false);
    const crd = makeCard({ closingDay: 0, dueDay: 17 });
    await db.upsertCard(uid, crd, false);
    for (const row of rows) {
      await db.upsertTransaction(
        uid,
        makeTx({ ...row, id: `seed-${row.id}`, accountId: account.id, cardId: crd.id }),
        false
      );
    }
    const payment = await db.payCardInvoice(uid, crd.id, account.id, TODAY);
    expect(payment.amountCents).toBe(80_000);
  });
});

describe('mesmo "hoje" entre aparelho e servidor', () => {
  test('aceita o dia do cliente dentro de ±1 dia', () => {
    expect(resolveClientTodayISO('2026-12-17', '2026-12-18')).toBe('2026-12-17');
    expect(resolveClientTodayISO('2026-12-18', '2026-12-18')).toBe('2026-12-18');
    expect(resolveClientTodayISO('2027-01-01', '2026-12-31')).toBe('2027-01-01');
  });

  test('fora da janela ou inválido vale o hoje do servidor', () => {
    expect(resolveClientTodayISO('2026-12-10', '2026-12-18')).toBe('2026-12-18');
    expect(resolveClientTodayISO('2027-06-01', '2026-12-18')).toBe('2026-12-18');
    expect(resolveClientTodayISO('2026-02-30', '2026-12-18')).toBe('2026-12-18');
    expect(resolveClientTodayISO('lixo', '2026-12-18')).toBe('2026-12-18');
    expect(resolveClientTodayISO(undefined, '2026-12-18')).toBe('2026-12-18');
    expect(resolveClientTodayISO(20261218, '2026-12-18')).toBe('2026-12-18');
  });
});
