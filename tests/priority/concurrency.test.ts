import { describe, expect, test } from 'bun:test';
import {
  accountBalanceCents,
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
import {
  EXTERNAL_ID_NOTE_PREFIX,
  markDuplicates,
  type StatementEntry,
} from '../../src/utils/statementImport';
import type { Account, Transaction } from '../../src/types/lumen';

/**
 * Concorrência na camada de banco real em modo local isolado
 * (helpers.ts) — sem rede, sem produção.
 *
 * Nota de fidelidade: no modo local as mutações são síncronas até o
 * primeiro await (sync stubado), então Promise.all exercita a
 * intercalação de chamadas, mas não contenção real de Postgres/REST.
 * Onde a garantia depende do modo (ex.: FOR UPDATE no PG, transição
 * condicional no REST), o teste fixa o comportamento observável aqui.
 * Contenção real de Postgres: opt-in tests/live/concurrency-pg.ts
 * (banco descartável). Corridas do PostgREST seguem sem reprodução.
 */

const TODAY = '2026-12-15';

async function seedTwoAccounts(
  db: TestDb,
  uid: string
): Promise<[Account, Account]> {
  const a = makeAccount({ name: 'Conta A', initialBalanceCents: 100_000 });
  const b = makeAccount({ name: 'Conta B', initialBalanceCents: 50_000 });
  await db.upsertAccount(uid, a, false);
  await db.upsertAccount(uid, b, false);
  return [a, b];
}

describe('[em memória/local] upserts simultâneos', () => {
  test('N receitas/despesas/transferências em paralelo: contagem e saldo final exatos', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [a, b] = await seedTwoAccounts(db, uid);

    const N = 20;
    const txs: Transaction[] = [];
    let incomeSum = 0;
    let expenseSum = 0;
    let transferSum = 0;
    for (let i = 0; i < N; i++) {
      const income = 1_000 + i * 37;
      const expense = 500 + i * 29;
      const transfer = 300 + i * 13;
      incomeSum += income;
      expenseSum += expense;
      transferSum += transfer;
      txs.push(
        makeTx({
          title: `Receita ${i}`,
          type: 'income',
          category: 'Salário',
          accountId: a.id,
          amountCents: income,
        }),
        makeTx({
          title: `Despesa ${i}`,
          type: 'expense',
          accountId: a.id,
          amountCents: expense,
        }),
        makeTx({
          title: `Transferência ${i}`,
          type: 'transfer',
          category: 'Transferência',
          accountId: a.id,
          targetAccountId: b.id,
          amountCents: transfer,
        })
      );
    }

    await Promise.all(txs.map((tx) => db.upsertTransaction(uid, tx, false)));

    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(3 * N);
    // Nenhum id perdido nem duplicado.
    expect(new Set(data.transactions.map((t) => t.id)).size).toBe(3 * N);

    const expectedA = 100_000 + incomeSum - expenseSum - transferSum;
    const expectedB = 50_000 + transferSum;
    expect(await accountBalanceCents(db, uid, a.id)).toBe(expectedA);
    expect(await accountBalanceCents(db, uid, b.id)).toBe(expectedB);
    // Transferências conservam; só receita/despesa movem o total.
    expect(await totalBalanceCents(db, uid)).toBe(
      150_000 + incomeSum - expenseSum
    );
  });
});

describe('[em memória/local] pagamento de fatura concorrente', () => {
  test('3 payCardInvoice simultâneos: exatamente 1 sucesso, 1 débito, demais 400', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);
    const card = makeCard();
    await db.upsertCard(uid, card, false);
    for (const amountCents of [40_000, 25_500]) {
      await db.upsertTransaction(
        uid,
        makeTx({
          title: 'Compra no cartão',
          accountId: account.id,
          cardId: card.id,
          amountCents,
          date: '2026-12-10',
          status: 'pending',
        }),
        false
      );
    }

    const results = await Promise.allSettled([
      db.payCardInvoice(uid, card.id, account.id, TODAY),
      db.payCardInvoice(uid, card.id, account.id, TODAY),
      db.payCardInvoice(uid, card.id, account.id, TODAY),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected'
    );
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(2);
    for (const r of rejected) {
      expect(httpStatus(r.reason)).toBe(400);
    }

    const data = await db.getUserData(uid);
    const payments = data.transactions.filter((t) =>
      t.title.startsWith('Pagamento Fatura')
    );
    expect(payments).toHaveLength(1);
    expect(must(payments[0]).amountCents).toBe(65_500);
    // Conta debitada uma única vez; compras baixadas uma única vez.
    expect(await accountBalanceCents(db, uid, account.id)).toBe(
      100_000 - 65_500
    );
    const purchases = data.transactions.filter((t) => t.cardId === card.id);
    expect(purchases).toHaveLength(2);
    expect(purchases.every((t) => t.status === 'paid')).toBe(true);
  });
});

/* --------------------- Importação de extrato --------------------- */

/**
 * Fluxo real de importação (StatementImportModal + rota de import):
 * o cliente lê as transações existentes, markDuplicates marca as já
 * lançadas, monta as selecionadas com o FITID em externalId (e nas
 * notes, por compatibilidade) e o servidor gera um id NOVO por item.
 * O servidor impõe unicidade de externalId por usuário entre visíveis
 * (índice parcial, migração 006): duplicado é ignorado, não inserido.
 */
const STATEMENT: StatementEntry[] = [
  {
    externalId: 'FIT-001',
    date: '2026-12-01',
    title: 'Salário',
    amountCents: 540_000,
    type: 'income',
    category: 'Salário',
  },
  {
    externalId: 'FIT-002',
    date: '2026-12-03',
    title: 'Mercado',
    amountCents: 32_150,
    type: 'expense',
    category: 'Mercado',
  },
  {
    externalId: 'FIT-003',
    date: '2026-12-05',
    title: 'Farmácia',
    amountCents: 8_990,
    type: 'expense',
    category: 'Saúde',
  },
];
const STATEMENT_NET_CENTS = 540_000 - 32_150 - 8_990;

/** Uma "importação" completa, como o cliente faz: lê, marca, insere. */
async function importStatement(
  db: TestDb,
  uid: string,
  accountId: string,
  snapshot?: Transaction[]
): Promise<number> {
  const existing = snapshot ?? (await db.getUserData(uid)).transactions;
  const duplicates = markDuplicates(STATEMENT, existing, { accountId });
  const toInsert = STATEMENT.filter((_, i) => !duplicates[i]).map((entry) =>
    makeTx({
      // A rota gera tx_<uuid> novo a cada importação, mesmo p/ o mesmo FITID.
      id: `tx_${crypto.randomUUID()}`,
      title: entry.title,
      amountCents: entry.amountCents,
      type: entry.type,
      category: entry.category,
      accountId,
      date: entry.date,
      status: 'paid',
      externalId: entry.externalId,
      notes: `Importado do extrato bancário · ${EXTERNAL_ID_NOTE_PREFIX}${entry.externalId}`,
    })
  );
  if (toInsert.length === 0) return 0;
  const { created } = await db.insertTransactionsBulk(uid, toInsert);
  return created.length;
}

describe('[em memória/local] importação duplicada', () => {
  test('reimportação sequencial do mesmo extrato não duplica (markDuplicates contra estado fresco)', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    expect(await importStatement(db, uid, account.id)).toBe(3);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(
      100_000 + STATEMENT_NET_CENTS
    );

    // Segunda importação lê o estado já atualizado: tudo duplicado,
    // nada inserido, saldo intacto.
    expect(await importStatement(db, uid, account.id)).toBe(0);
    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(3);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(
      100_000 + STATEMENT_NET_CENTS
    );
  });

  test('duas importações simultâneas do mesmo extrato NÃO duplicam (unicidade de externalId no servidor)', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    // As duas "abas/dispositivos" leem o estado ANTES de qualquer
    // inserção — markDuplicates não vê duplicata em nenhuma das duas;
    // quem barra a segunda é o servidor.
    const snapshot = (await db.getUserData(uid)).transactions;
    const inserted = await Promise.all([
      importStatement(db, uid, account.id, snapshot),
      importStatement(db, uid, account.id, snapshot),
    ]);
    expect([...inserted].sort()).toEqual([0, 3]);

    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(3);
    for (const entry of STATEMENT) {
      const copies = data.transactions.filter(
        (t) => t.externalId === entry.externalId
      );
      expect(copies).toHaveLength(1);
    }
    // O extrato contou uma única vez no saldo.
    expect(await accountBalanceCents(db, uid, account.id)).toBe(
      100_000 + STATEMENT_NET_CENTS
    );
  });

  test('FITID repetido dentro do mesmo lote entra uma vez; sem externalId insere como antes', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    const withFitid = () =>
      makeTx({
        id: `tx_${crypto.randomUUID()}`,
        accountId: account.id,
        amountCents: 1_000,
        externalId: 'FIT-DUP',
      });
    const manual = () =>
      makeTx({
        id: `tx_${crypto.randomUUID()}`,
        accountId: account.id,
        amountCents: 2_000,
      });
    const { created, skipped } = await db.insertTransactionsBulk(uid, [
      withFitid(),
      withFitid(),
      manual(),
      manual(),
    ]);
    expect(created).toHaveLength(3);
    expect(skipped).toBe(1);
    expect((await db.getUserData(uid)).transactions).toHaveLength(3);
  });

  test('legado só nas notas dedupa; outro usuário pode usar o mesmo FITID', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Dona Um');
    const otherUid = await seedUser(db, 'Dono Dois');
    const [account] = await seedTwoAccounts(db, uid);
    const [otherAccount] = await seedTwoAccounts(db, otherUid);

    // Registro antigo: FITID só nas notes, sem externalId.
    await db.upsertTransaction(
      uid,
      makeTx({
        accountId: account.id,
        amountCents: 5_000,
        notes: 'Importado do extrato bancário · FITID:FIT-LEGADO',
      }),
      false
    );
    const again = await db.insertTransactionsBulk(uid, [
      makeTx({
        id: `tx_${crypto.randomUUID()}`,
        accountId: account.id,
        amountCents: 5_000,
        externalId: 'FIT-LEGADO',
      }),
    ]);
    expect(again.created).toHaveLength(0);
    expect(again.skipped).toBe(1);

    const other = await db.insertTransactionsBulk(otherUid, [
      makeTx({
        id: `tx_${crypto.randomUUID()}`,
        accountId: otherAccount.id,
        amountCents: 5_000,
        externalId: 'FIT-LEGADO',
      }),
    ]);
    expect(other.created).toHaveLength(1);
  });

  test('soft-deleted não bloqueia reimportação; restaurar o antigo depois responde 409', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    const original = makeTx({
      accountId: account.id,
      amountCents: 7_000,
      externalId: 'FIT-DEL',
    });
    await db.upsertTransaction(uid, original, false);
    await db.deleteTransaction(uid, original.id);

    const reimported = await db.insertTransactionsBulk(uid, [
      makeTx({
        id: `tx_${crypto.randomUUID()}`,
        accountId: account.id,
        amountCents: 7_000,
        externalId: 'FIT-DEL',
      }),
    ]);
    expect(reimported.created).toHaveLength(1);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(93_000);

    // Desfazer a exclusão antiga duplicaria o dinheiro: 409, saldo intacto.
    let status: number | null = 0;
    try {
      await db.restoreTransaction(uid, original.id);
    } catch (err) {
      status = httpStatus(err);
    }
    expect(status).toBe(409);
    expect((await db.getUserData(uid)).transactions).toHaveLength(1);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(93_000);
  });
});

describe('[em memória/local] delete/restore/toggle simultâneos', () => {
  test('delete + restore concorrentes: estado final consistente nas duas ordens', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    const tx = makeTx({
      title: 'Despesa',
      accountId: account.id,
      amountCents: 12_000,
    });
    await db.upsertTransaction(uid, tx, false);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(88_000);

    // Excluir e desfazer "ao mesmo tempo": o restore enxerga o delete
    // e reaplica — visível, saldo com a despesa, uma única transação.
    await Promise.all([
      db.deleteTransaction(uid, tx.id),
      db.restoreTransaction(uid, tx.id),
    ]);
    let data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(1);
    expect(must(data.transactions[0]).id).toBe(tx.id);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(88_000);

    // Ordem inversa sobre item visível: termina excluído e o saldo
    // volta — nunca meio-aplicado.
    await Promise.all([
      db.restoreTransaction(uid, tx.id),
      db.deleteTransaction(uid, tx.id),
    ]);
    data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(0);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(100_000);
  });

  test('toggle simultâneo (2×) volta ao estado original; saldo coerente com o status', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    const tx = makeTx({
      title: 'Despesa',
      accountId: account.id,
      amountCents: 12_000,
      status: 'paid',
    });
    await db.upsertTransaction(uid, tx, false);

    await Promise.all([
      db.toggleTransactionStatus(uid, tx.id),
      db.toggleTransactionStatus(uid, tx.id),
    ]);

    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(1);
    expect(must(data.transactions[0]).status).toBe('paid');
    expect(await accountBalanceCents(db, uid, account.id)).toBe(88_000);
  });

  test('toggle + delete concorrentes não corrompem: termina excluído, saldo revertido', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const [account] = await seedTwoAccounts(db, uid);

    const tx = makeTx({
      title: 'Despesa',
      accountId: account.id,
      amountCents: 12_000,
      status: 'paid',
    });
    await db.upsertTransaction(uid, tx, false);

    // Dependendo da ordem, o toggle pode falhar com 404 (item já
    // excluído) — o que não pode é sobrar estado inconsistente.
    const results = await Promise.allSettled([
      db.toggleTransactionStatus(uid, tx.id),
      db.deleteTransaction(uid, tx.id),
    ]);
    const failures = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected'
    );
    for (const failure of failures) {
      expect(httpStatus(failure.reason)).toBe(404);
    }

    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(0);
    expect(await accountBalanceCents(db, uid, account.id)).toBe(100_000);

    // E o restore posterior devolve exatamente uma transação coerente:
    // saldo bate com o status que ela tiver.
    const restored = await db.restoreTransaction(uid, tx.id);
    const expected =
      restored.status === 'paid' ? 100_000 - 12_000 : 100_000;
    expect(await accountBalanceCents(db, uid, account.id)).toBe(expected);
    expect((await db.getUserData(uid)).transactions).toHaveLength(1);
  });
});
