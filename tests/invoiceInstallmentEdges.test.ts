/**
 * Bordas de maior risco entre parcelas e ciclo de fatura que os
 * testes existentes (cardInvoiceCycle/installments/invoiceSingleSource)
 * não cruzavam: grupo parcelado atravessando o fechamento, pagamento
 * da fatura anterior sem tocar nas parcelas e crédito sozinho num
 * ciclo abatendo o seguinte sem fatura negativa.
 */
import { describe, expect, test } from 'bun:test';
import {
  cardInvoiceCycleForDate,
  getCardInvoiceSummary,
} from '../src/utils/cardInvoiceCycle';
import {
  expandInstallments,
  installmentScopeTargets,
} from '../src/utils/installments';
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
    id: `tx-edge-${seq}`,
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

describe('parcelas × ciclo de fatura', () => {
  test('grupo após o fechamento: fatura atual é a anterior, parcelas nas próximas', () => {
    const rows = must(
      expandInstallments({
        base: {
          title: 'Notebook',
          amountCents: 30_000,
          type: 'expense',
          category: 'Equipamentos',
          accountId: '',
          cardId: card.id,
          date: '2026-12-15', // depois do fechamento (dia 10)
          status: 'pending',
          installmentCurrent: 1,
          installmentTotal: 3,
        },
        mode: 'installment',
        groupId: 'grp-edge',
        makeId: () => `parcela-${(seq += 1)}`,
      }) ?? undefined
    );
    const earlier = tx({ amountCents: 10_000, date: '2026-12-05' });
    const summary = getCardInvoiceSummary(
      card,
      [earlier, ...rows],
      '2026-12-15'
    );
    // Atual: só a compra do ciclo que fechou dia 10 (vence 17/12).
    expect(summary.openCents).toBe(10_000);
    expect(summary.cycle?.dueDate).toBe('2026-12-17');
    // Próximas: as 3 parcelas, cada uma no seu ciclo.
    expect(summary.nextCents).toBe(90_000);
    expect(summary.committedCents).toBe(100_000);
  });

  test('pagar a fatura anterior não baixa nenhuma parcela do grupo', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'ParcelasCiclo');
    const account = makeAccount({ initialBalanceCents: 500_000 });
    await db.upsertAccount(uid, account, false);
    const crd = makeCard({ closingDay: 10, dueDay: 17 });
    await db.upsertCard(uid, crd, false);

    const earlier = makeTx({
      accountId: account.id,
      cardId: crd.id,
      status: 'pending',
      amountCents: 10_000,
      date: '2026-12-05',
      title: 'Antes do fechamento',
    });
    await db.upsertTransaction(uid, earlier, false);
    const rows = must(
      expandInstallments({
        base: {
          title: 'Notebook',
          amountCents: 30_000,
          type: 'expense',
          category: 'Equipamentos',
          accountId: '',
          cardId: crd.id,
          date: '2026-12-15',
          status: 'pending',
          installmentCurrent: 1,
          installmentTotal: 3,
        },
        mode: 'installment',
        groupId: 'grp-edge-db',
        makeId: () => `parcela-db-${(seq += 1)}`,
      }) ?? undefined
    );
    for (const row of rows) await db.upsertTransaction(uid, row, false);

    const payment = await db.payCardInvoice(uid, crd.id, account.id, '2026-12-15');
    expect(payment.amountCents).toBe(10_000);

    const data = await db.getUserData(uid);
    const byId = new Map(data.transactions.map((t) => [t.id, t]));
    expect(must(byId.get(earlier.id)).status).toBe('paid');
    for (const row of rows) {
      expect(must(byId.get(row.id)).status).toBe('pending');
    }
    // Sem a fatura anterior, a atual passa a ser a 1ª parcela
    // (ciclo que fecha 10/01, vence 17/01) e o resto fica nas próximas.
    const summary = getCardInvoiceSummary(crd, data.transactions, '2026-12-15');
    expect(summary.openCents).toBe(30_000);
    expect(summary.cycle?.dueDate).toBe('2027-01-17');
    expect(summary.nextCents).toBe(60_000);
  });

  test('crédito sozinho num ciclo abate o seguinte, sem fatura negativa', () => {
    const credit = tx({
      type: 'income',
      amountCents: 8_000,
      date: '2026-12-05',
      title: 'Estorno',
    });
    const purchase = tx({ amountCents: 10_000, date: '2026-12-15' });
    const summary = getCardInvoiceSummary(card, [credit, purchase], '2026-12-15');
    expect(summary.openCents).toBe(2_000);
    expect(summary.committedCents).toBe(2_000);
  });

  test('fecha 31 vence 31: dia igual vai pro mês seguinte com clamp', () => {
    expect(cardInvoiceCycleForDate(31, 31, '2027-01-15')?.dueDate).toBe(
      '2027-02-28'
    );
    expect(cardInvoiceCycleForDate(31, 31, '2028-01-15')?.dueDate).toBe(
      '2028-02-29'
    );
  });

  test('escopos de parcela: single, future e all a partir do meio', () => {
    const rows = must(
      expandInstallments({
        base: {
          title: 'Notebook',
          amountCents: 10_000,
          type: 'expense',
          category: 'Equipamentos',
          accountId: '',
          cardId: card.id,
          date: '2026-10-15',
          status: 'pending',
          installmentCurrent: 1,
          installmentTotal: 6,
        },
        mode: 'installment',
        groupId: 'grp-scope',
        makeId: () => `scope-${(seq += 1)}`,
      }) ?? undefined
    );
    const middle = must(rows[2]); // parcela 3/6
    expect(
      installmentScopeTargets(rows, middle, 'single').map(
        (r) => r.installmentCurrent
      )
    ).toEqual([3]);
    expect(
      installmentScopeTargets(rows, middle, 'future').map(
        (r) => r.installmentCurrent
      )
    ).toEqual([3, 4, 5, 6]);
    expect(
      installmentScopeTargets(rows, middle, 'all').map(
        (r) => r.installmentCurrent
      )
    ).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
