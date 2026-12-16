import { describe, expect, test } from 'bun:test';
import {
  accountBalanceCents,
  captureError,
  createTestDb,
  httpStatus,
  makeAccount,
  makeCard,
  makeTx,
  must,
  seedUser,
  totalBalanceCents,
  type TestDb,
} from './helpers';
import { getCardOpenInvoiceCents } from '../../src/data/lumenRepository';
import type { Account, CreditCard, Transaction } from '../../src/types/lumen';

/**
 * Dinheiro: conservação em transferências e pagamento de fatura.
 * Camada de banco real em modo local isolado (helpers.ts) — sem rede,
 * sem produção. Saldos sempre via getAccountBalanceCents (o do app).
 */

const TODAY = '2026-12-15';

async function seedAccounts(
  db: TestDb,
  uid: string,
  balances: number[]
): Promise<Account[]> {
  const accounts: Account[] = [];
  for (const [i, initialBalanceCents] of balances.entries()) {
    const account = makeAccount({
      name: `Conta ${String.fromCharCode(65 + i)}`,
      initialBalanceCents,
    });
    await db.upsertAccount(uid, account, false);
    accounts.push(account);
  }
  return accounts;
}

function transferTx(
  from: Account,
  to: Account,
  amountCents: number,
  overrides: Partial<Transaction> = {}
): Transaction {
  return makeTx({
    title: 'Transferência entre contas',
    type: 'transfer',
    category: 'Transferência',
    accountId: from.id,
    targetAccountId: to.id,
    amountCents,
    date: '2026-12-10',
    status: 'paid',
    ...overrides,
  });
}

async function balances(
  db: TestDb,
  uid: string,
  accounts: Account[]
): Promise<number[]> {
  return Promise.all(
    accounts.map((a) => accountBalanceCents(db, uid, a.id))
  );
}

describe('transferências: conservação de saldo', () => {
  test('transferência paga move o valor exato e conserva a soma total', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [a, b] = await seedAccounts(db, uid, [100_000, 50_000]) as [
      Account,
      Account,
    ];

    expect(await totalBalanceCents(db, uid)).toBe(150_000);

    await db.upsertTransaction(uid, transferTx(a, b, 30_000), false);

    expect(await balances(db, uid, [a, b])).toEqual([70_000, 80_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);
  });

  test('editar valor e depois destino mantém a conservação (sem duplicar nem sumir)', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [a, b, c] = (await seedAccounts(db, uid, [
      100_000,
      50_000,
      0,
    ])) as [Account, Account, Account];

    const tx = transferTx(a, b, 30_000);
    await db.upsertTransaction(uid, tx, false);
    expect(await balances(db, uid, [a, b, c])).toEqual([70_000, 80_000, 0]);

    // Edita o valor: 30_000 -> 45_000 (mesmo id, isEdit).
    await db.upsertTransaction(uid, { ...tx, amountCents: 45_000 }, true);
    expect(await balances(db, uid, [a, b, c])).toEqual([55_000, 95_000, 0]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);

    // Edita o destino: B -> C. B volta ao inicial, C recebe.
    await db.upsertTransaction(
      uid,
      { ...tx, amountCents: 45_000, targetAccountId: c.id },
      true
    );
    expect(await balances(db, uid, [a, b, c])).toEqual([55_000, 50_000, 45_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);

    // Continua sendo UMA transação, não uma por edição.
    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(1);
  });

  test('excluir (soft) reverte os dois lados; restore reaplica com o mesmo id', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [a, b] = (await seedAccounts(db, uid, [100_000, 50_000])) as [
      Account,
      Account,
    ];

    const tx = transferTx(a, b, 30_000);
    await db.upsertTransaction(uid, tx, false);
    expect(await balances(db, uid, [a, b])).toEqual([70_000, 80_000]);

    await db.deleteTransaction(uid, tx.id);
    expect(await balances(db, uid, [a, b])).toEqual([100_000, 50_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);
    expect((await db.getUserData(uid)).transactions).toHaveLength(0);

    const restored = await db.restoreTransaction(uid, tx.id);
    expect(restored.id).toBe(tx.id);
    expect(await balances(db, uid, [a, b])).toEqual([70_000, 80_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);
    expect((await db.getUserData(uid)).transactions).toHaveLength(1);
  });

  test('transferência pending não mexe em nenhum saldo até ser paga', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [a, b] = (await seedAccounts(db, uid, [100_000, 50_000])) as [
      Account,
      Account,
    ];

    const tx = transferTx(a, b, 30_000, { status: 'pending' });
    await db.upsertTransaction(uid, tx, false);
    expect(await balances(db, uid, [a, b])).toEqual([100_000, 50_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);

    await db.upsertTransaction(uid, { ...tx, status: 'paid' }, true);
    expect(await balances(db, uid, [a, b])).toEqual([70_000, 80_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);
  });

  test('transferência maior que o saldo: origem fica negativa e a soma se conserva (comportamento atual, sem regra nova)', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [a, b] = (await seedAccounts(db, uid, [100_000, 50_000])) as [
      Account,
      Account,
    ];

    // Nenhuma camada bloqueia saldo negativo hoje; o teste fixa a
    // conservação, não uma regra de negócio nova.
    await db.upsertTransaction(uid, transferTx(a, b, 150_000), false);

    expect(await balances(db, uid, [a, b])).toEqual([-50_000, 200_000]);
    expect(await totalBalanceCents(db, uid)).toBe(150_000);
  });
});

/* ------------------------------ Fatura ------------------------------ */

interface InvoiceFixture {
  account: Account;
  card: CreditCard;
  dueA: Transaction; // compra pending vencida
  dueB: Transaction; // compra pending vencida
  future: Transaction; // parcela futura (próximo ciclo)
  credit: Transaction; // crédito/estorno pending na fatura
  deleted: Transaction; // compra pending soft-deleted
}

/** Fatura bruta vencida (só despesas): 40_000 + 25_500. */
const DUE_EXPENSES_CENTS = 65_500;
/** Fatura como a UI exibe (getCardOpenInvoiceCents abate o crédito). */
const DUE_NET_CENTS = DUE_EXPENSES_CENTS - 5_000;

async function seedInvoice(db: TestDb, uid: string): Promise<InvoiceFixture> {
  const [account] = (await seedAccounts(db, uid, [200_000])) as [Account];
  const card = makeCard();
  await db.upsertCard(uid, card, false);

  const cardTx = (overrides: Partial<Transaction>): Transaction =>
    makeTx({
      accountId: account.id,
      cardId: card.id,
      status: 'pending',
      ...overrides,
    });

  const dueA = cardTx({
    title: 'Compra A',
    amountCents: 40_000,
    date: '2026-12-01',
  });
  const dueB = cardTx({
    title: 'Compra B',
    amountCents: 25_500,
    date: '2026-12-10',
  });
  const future = cardTx({
    title: 'Parcela futura',
    amountCents: 30_000,
    date: '2027-01-10',
    installmentCurrent: 2,
    installmentTotal: 3,
  });
  const credit = cardTx({
    title: 'Estorno',
    type: 'income',
    amountCents: 5_000,
    date: '2026-12-12',
  });
  const deleted = cardTx({
    title: 'Compra excluída',
    amountCents: 9_999,
    date: '2026-12-05',
  });

  for (const tx of [dueA, dueB, future, credit, deleted]) {
    await db.upsertTransaction(uid, tx, false);
  }
  await db.deleteTransaction(uid, deleted.id);

  return { account, card, dueA, dueB, future, credit, deleted };
}

function paymentTxs(transactions: Transaction[]): Transaction[] {
  return transactions.filter((t) => t.title.startsWith('Pagamento Fatura'));
}

describe('pagamento de fatura', () => {
  test('debita só as compras vencidas: parcela futura e compra excluída ficam fora', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const fx = await seedInvoice(db, uid);

    // Compras no cartão não mexem no saldo da conta antes do pagamento.
    expect(await accountBalanceCents(db, uid, fx.account.id)).toBe(200_000);

    const payment = await db.payCardInvoice(
      uid,
      fx.card.id,
      fx.account.id,
      TODAY
    );

    // Futuras (30_000) e excluída (9_999) fora do débito; o crédito
    // pending vencido (5_000) abate: cobra o líquido exibido.
    expect(payment.amountCents).toBe(DUE_NET_CENTS);
    expect(payment.type).toBe('expense');
    expect(payment.status).toBe('paid');
    expect(payment.accountId).toBe(fx.account.id);
    expect(await accountBalanceCents(db, uid, fx.account.id)).toBe(
      200_000 - DUE_NET_CENTS
    );

    const data = await db.getUserData(uid);
    const byId = new Map(data.transactions.map((t) => [t.id, t]));
    // Vencidas e crédito consumido baixados; futura continua pending;
    // a excluída segue invisível (não foi ressuscitada nem paga).
    expect(must(byId.get(fx.dueA.id)).status).toBe('paid');
    expect(must(byId.get(fx.dueB.id)).status).toBe('paid');
    expect(must(byId.get(fx.future.id)).status).toBe('pending');
    expect(must(byId.get(fx.credit.id)).status).toBe('paid');
    expect(byId.has(fx.deleted.id)).toBe(false);
    expect(paymentTxs(data.transactions)).toHaveLength(1);
  });

  test('crédito/estorno pending abate a fatura: exibido = cobrado', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const fx = await seedInvoice(db, uid);

    // O que a UI mostra como fatura aberta (e os Avisos usam): líquido.
    const before = await db.getUserData(uid);
    const displayed = getCardOpenInvoiceCents(
      fx.card,
      before.transactions,
      TODAY
    );
    expect(displayed).toBe(DUE_NET_CENTS);

    const payment = await db.payCardInvoice(
      uid,
      fx.card.id,
      fx.account.id,
      TODAY
    );
    expect(payment.amountCents).toBe(displayed);

    // Depois do pagamento não resta fatura vencida aberta (só a futura).
    const after = await db.getUserData(uid);
    expect(getCardOpenInvoiceCents(fx.card, after.transactions, TODAY)).toBe(0);
  });

  test('crédito igual às despesas: líquido zero, nada debitado, tudo baixado', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = (await seedAccounts(db, uid, [200_000])) as [Account];
    const card = makeCard();
    await db.upsertCard(uid, card, false);
    const expense = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      amountCents: 10_000, date: '2026-12-01',
    });
    const credit = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      type: 'income', amountCents: 10_000, date: '2026-12-02',
    });
    await db.upsertTransaction(uid, expense, false);
    await db.upsertTransaction(uid, credit, false);

    const payment = await db.payCardInvoice(uid, card.id, account.id, TODAY);
    expect(payment.amountCents).toBe(0);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(200_000);
    const data = await db.getUserData(uid);
    expect(paymentTxs(data.transactions)).toHaveLength(0);
    expect(data.transactions.every((t) => t.status === 'paid')).toBe(true);
  });

  test('crédito maior que as despesas: sem débito e excedente vira crédito pending do próximo ciclo', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = (await seedAccounts(db, uid, [200_000])) as [Account];
    const card = makeCard();
    await db.upsertCard(uid, card, false);
    const expense = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      amountCents: 10_000, date: '2026-12-01',
    });
    const credit = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      type: 'income', amountCents: 15_000, date: '2026-12-02',
    });
    await db.upsertTransaction(uid, expense, false);
    await db.upsertTransaction(uid, credit, false);

    const payment = await db.payCardInvoice(uid, card.id, account.id, TODAY);
    expect(payment.amountCents).toBe(0);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(200_000);

    const data = await db.getUserData(uid);
    expect(paymentTxs(data.transactions)).toHaveLength(0);
    const byId = new Map(data.transactions.map((t) => [t.id, t]));
    expect(must(byId.get(expense.id)).status).toBe('paid');
    expect(must(byId.get(credit.id)).status).toBe('paid');
    // Excedente de 5_000 não some: crédito pending novo no cartão.
    const remainder = data.transactions.filter(
      (t) => t.title.startsWith('Crédito de fatura')
    );
    expect(remainder).toHaveLength(1);
    expect(must(remainder[0]).amountCents).toBe(5_000);
    expect(must(remainder[0]).status).toBe('pending');
    expect(must(remainder[0]).type).toBe('income');

    // Próximo ciclo: compra de 8_000 vencida cobra só 3_000 líquidos.
    const next = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      amountCents: 8_000, date: '2026-12-14',
    });
    await db.upsertTransaction(uid, next, false);
    const second = await db.payCardInvoice(uid, card.id, account.id, TODAY);
    expect(second.amountCents).toBe(3_000);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(197_000);
  });

  test('só crédito pending, sem despesa vencida: 400 e crédito continua pending', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = (await seedAccounts(db, uid, [200_000])) as [Account];
    const card = makeCard();
    await db.upsertCard(uid, card, false);
    const credit = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      type: 'income', amountCents: 5_000, date: '2026-12-02',
    });
    await db.upsertTransaction(uid, credit, false);

    const err = await captureError(() =>
      db.payCardInvoice(uid, card.id, account.id, TODAY)
    );
    expect(httpStatus(err)).toBe(400);
    const data = await db.getUserData(uid);
    expect(must(data.transactions[0]).status).toBe('pending');
    expect(await accountBalanceCents(db, uid, account.id)).toBe(200_000);
  });

  test('crédito com data futura não abate a fatura vencida de hoje', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = (await seedAccounts(db, uid, [200_000])) as [Account];
    const card = makeCard();
    await db.upsertCard(uid, card, false);
    const expense = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      amountCents: 10_000, date: '2026-12-01',
    });
    const futureCredit = makeTx({
      accountId: account.id, cardId: card.id, status: 'pending',
      type: 'income', amountCents: 4_000, date: '2027-01-05',
    });
    await db.upsertTransaction(uid, expense, false);
    await db.upsertTransaction(uid, futureCredit, false);

    const before = await db.getUserData(uid);
    expect(getCardOpenInvoiceCents(card, before.transactions, TODAY)).toBe(10_000);
    const payment = await db.payCardInvoice(uid, card.id, account.id, TODAY);
    expect(payment.amountCents).toBe(10_000);
    const data = await db.getUserData(uid);
    const byId = new Map(data.transactions.map((t) => [t.id, t]));
    expect(must(byId.get(futureCredit.id)).status).toBe('pending');
  });

  test('segunda chamada sequencial lança 400 e não gera segundo débito', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const fx = await seedInvoice(db, uid);

    await db.payCardInvoice(uid, fx.card.id, fx.account.id, TODAY);
    const balanceAfterFirst = await accountBalanceCents(
      db,
      uid,
      fx.account.id
    );
    expect(balanceAfterFirst).toBe(200_000 - DUE_NET_CENTS);

    const err = await captureError(() =>
      db.payCardInvoice(uid, fx.card.id, fx.account.id, TODAY)
    );
    expect(httpStatus(err)).toBe(400);

    // Nada mudou: um único débito, saldo debitado uma única vez.
    expect(await accountBalanceCents(db, uid, fx.account.id)).toBe(
      balanceAfterFirst
    );
    const data = await db.getUserData(uid);
    expect(paymentTxs(data.transactions)).toHaveLength(1);
  });

  test('conta de outro usuário ou cartão alheio: 404 sem nenhum débito', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Dona Um');
    const otherUid = await seedUser(db, 'Dono Dois');
    const fx = await seedInvoice(db, uid);
    const other = await seedInvoice(db, otherUid);

    // Meu cartão, conta do outro.
    const errAccount = await captureError(() =>
      db.payCardInvoice(uid, fx.card.id, other.account.id, TODAY)
    );
    expect(httpStatus(errAccount)).toBe(404);

    // Cartão do outro, minha conta.
    const errCard = await captureError(() =>
      db.payCardInvoice(uid, other.card.id, fx.account.id, TODAY)
    );
    expect(httpStatus(errCard)).toBe(404);

    // O outro tentando pagar a MINHA fatura com a conta dele.
    const errCross = await captureError(() =>
      db.payCardInvoice(otherUid, fx.card.id, other.account.id, TODAY)
    );
    expect(httpStatus(errCross)).toBe(404);

    // Nenhum débito, nenhum pagamento criado, faturas intactas (pending).
    for (const [owner, fixture] of [
      [uid, fx],
      [otherUid, other],
    ] as const) {
      expect(await accountBalanceCents(db, owner, fixture.account.id)).toBe(
        200_000
      );
      const data = await db.getUserData(owner);
      expect(paymentTxs(data.transactions)).toHaveLength(0);
      const due = must(data.transactions.find((t) => t.id === fixture.dueA.id));
      expect(due.status).toBe('pending');
    }
  });
});
