import { beforeEach, describe, expect, test } from 'bun:test';
import {
  captureError,
  createTestDb,
  httpStatus,
  makeAccount,
  makeBudget,
  makeCard,
  makeGoal,
  makeSubscription,
  makeTx,
  must,
  seedUser,
  type TestDb,
} from './helpers.ts';

/**
 * Isolamento entre usuários na camada de banco (modo local isolado,
 * sem rede/produção): o usuário A nunca lê, edita, exclui nem opera
 * sobre dados do usuário B — e o erro não confirma que o id existe.
 *
 * Comportamento real observado no código (não inventado):
 * - Edição (isEdit=true) e operações (toggle, contribute, payCardInvoice,
 *   restore, update/deleteCategory) com id alheio/inexistente: 404.
 * - Deletes de conta/cartão/transação/orçamento/meta/assinatura com id
 *   alheio: no-op silencioso (resolve sem erro) — o que importa é o
 *   dado do dono ficar intacto, e é isso que estes testes travam.
 * - deleteCategory é a exceção entre os deletes: 404.
 */

interface Seed {
  userId: string;
  accountId: string;
  cardId: string;
  txId: string;
  budgetId: string;
  goalId: string;
  subId: string;
  categoryId: string;
  categoryName: string;
}

/** Marcadores únicos por usuário: qualquer vazamento aparece no JSON. */
const TAG_A = 'SegredoA';
const TAG_B = 'SegredoB';

let db: TestDb;
let a: Seed;
let b: Seed;

async function seedFullUser(tag: string, name: string): Promise<Seed> {
  const userId = await seedUser(db, name);
  const categoryName = `Categoria ${tag}`;
  const category = await db.createCategory(userId, {
    name: categoryName,
    kind: 'expense',
    icon: 'tag',
  });
  const account = makeAccount({
    name: `Conta ${tag}`,
    institution: `Banco ${tag}`,
    initialBalanceCents: tag === TAG_B ? 777_000 : 111_000,
  });
  await db.upsertAccount(userId, account, false);
  const card = makeCard({
    name: `Cartão ${tag}`,
    issuer: `Emissor ${tag}`,
    lastFour: tag === TAG_B ? '9876' : '1234',
  });
  await db.upsertCard(userId, card, false);
  // Despesa pendente no cartão: fatura em aberto (canário do
  // payCardInvoice — se o isolamento falhasse, o pagamento passaria).
  const tx = makeTx({
    title: `Compra ${tag}`,
    amountCents: tag === TAG_B ? 54_321 : 12_345,
    category: categoryName,
    accountId: account.id,
    cardId: card.id,
    date: '2026-12-10',
    status: 'pending',
  });
  await db.upsertTransaction(userId, tx, false);
  const budget = makeBudget({
    category: categoryName,
    limitCents: tag === TAG_B ? 88_800 : 44_400,
  });
  await db.upsertBudget(userId, budget, false);
  const goal = makeGoal({
    title: `Meta ${tag}`,
    currentCents: tag === TAG_B ? 66_600 : 33_300,
  });
  await db.upsertGoal(userId, goal, false);
  const sub = makeSubscription({
    name: `Assinatura ${tag}`,
    category: categoryName,
    amountCents: tag === TAG_B ? 9_999 : 3_990,
    accountId: account.id,
    cardId: card.id,
    status: 'active',
  });
  await db.upsertSubscription(userId, sub, false);
  return {
    userId,
    accountId: account.id,
    cardId: card.id,
    txId: tx.id,
    budgetId: budget.id,
    goalId: goal.id,
    subId: sub.id,
    categoryId: category.id,
    categoryName,
  };
}

/** Foto completa dos dados visíveis do usuário, para comparar depois. */
async function snapshot(userId: string): Promise<string> {
  const data = await db.getUserData(userId);
  const categories = await db.listCategories(userId);
  return JSON.stringify({ data, categories });
}

function allIds(seed: Seed): string[] {
  return [
    seed.accountId,
    seed.cardId,
    seed.txId,
    seed.budgetId,
    seed.goalId,
    seed.subId,
    seed.categoryId,
  ];
}

/** Mensagem de erro não pode vazar nome, marcador nem id de B. */
function expectNoLeak(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  expect(message).not.toContain(TAG_B);
  expect(message).not.toContain('Beatriz');
  for (const id of allIds(b)) {
    expect(message).not.toContain(id);
  }
}

/** Espera 404 sem vazamento e devolve o erro para comparações. */
async function expect404(fn: () => Promise<unknown>): Promise<unknown> {
  const err = await captureError(fn);
  expect(httpStatus(err)).toBe(404);
  expectNoLeak(err);
  return err;
}

beforeEach(async () => {
  db = createTestDb();
  a = await seedFullUser(TAG_A, 'Alice SegredoA');
  b = await seedFullUser(TAG_B, 'Beatriz SegredoB');
});

describe('isolamento entre usuários — leitura', () => {
  test('getUserData de A só contém dados de A (nada de B)', async () => {
    const dataA = await db.getUserData(a.userId);
    expect(dataA.accounts.map((x) => x.id)).toEqual([a.accountId]);
    expect(dataA.cards.map((x) => x.id)).toEqual([a.cardId]);
    expect(dataA.transactions.map((x) => x.id)).toEqual([a.txId]);
    expect(dataA.budgets.map((x) => x.id)).toEqual([a.budgetId]);
    expect(dataA.goals.map((x) => x.id)).toEqual([a.goalId]);
    expect(dataA.subscriptions.map((x) => x.id)).toEqual([a.subId]);
    expect(dataA.categories.map((x) => x.id)).toEqual([a.categoryId]);

    const jsonA = JSON.stringify(dataA);
    expect(jsonA).toContain(TAG_A);
    expect(jsonA).not.toContain(TAG_B);
    for (const id of allIds(b)) expect(jsonA).not.toContain(id);

    // Simétrico: B também não enxerga A.
    const jsonB = JSON.stringify(await db.getUserData(b.userId));
    expect(jsonB).toContain(TAG_B);
    expect(jsonB).not.toContain(TAG_A);
    for (const id of allIds(a)) expect(jsonB).not.toContain(id);
  });

  test('listCategories de A não contém a categoria de B', async () => {
    const catsA = await db.listCategories(a.userId);
    expect(catsA.map((c) => c.id)).toEqual([a.categoryId]);
    expect(JSON.stringify(catsA)).not.toContain(TAG_B);
    expect(JSON.stringify(catsA)).not.toContain(b.categoryId);
  });
});

describe('isolamento entre usuários — edição', () => {
  test('editar cada entidade de B (isEdit=true) dá 404 e não muda A nem B', async () => {
    const beforeA = await snapshot(a.userId);
    const beforeB = await snapshot(b.userId);

    await expect404(() =>
      db.upsertAccount(
        a.userId,
        makeAccount({ id: b.accountId, name: 'Conta Invadida' }),
        true
      )
    );
    await expect404(() =>
      db.upsertCard(
        a.userId,
        makeCard({ id: b.cardId, name: 'Cartão Invadido' }),
        true
      )
    );
    await expect404(() =>
      db.upsertTransaction(
        a.userId,
        makeTx({
          id: b.txId,
          title: 'Compra Invadida',
          accountId: a.accountId,
          status: 'paid',
        }),
        true
      )
    );
    await expect404(() =>
      db.upsertBudget(
        a.userId,
        makeBudget({ id: b.budgetId, category: 'Invadido', limitCents: 1 }),
        true
      )
    );
    await expect404(() =>
      db.upsertGoal(
        a.userId,
        makeGoal({ id: b.goalId, title: 'Meta Invadida', currentCents: 0 }),
        true
      )
    );
    await expect404(() =>
      db.upsertSubscription(
        a.userId,
        makeSubscription({
          id: b.subId,
          name: 'Assinatura Invadida',
          status: 'canceled',
        }),
        true
      )
    );
    await expect404(() =>
      db.updateCategory(a.userId, b.categoryId, {
        name: 'Categoria Invadida',
        kind: 'expense',
        icon: 'tag',
      })
    );

    expect(await snapshot(b.userId)).toBe(beforeB);
    // A edição recusada também não cria cópia da entidade de B em A.
    expect(await snapshot(a.userId)).toBe(beforeA);
  });

  test('erro de id alheio é idêntico ao de id inexistente (não confirma existência)', async () => {
    const cases: Array<{
      label: string;
      foreign: () => Promise<unknown>;
      missing: () => Promise<unknown>;
    }> = [
      {
        label: 'conta',
        foreign: () =>
          db.upsertAccount(a.userId, makeAccount({ id: b.accountId }), true),
        missing: () =>
          db.upsertAccount(
            a.userId,
            makeAccount({ id: 'acc-inexistente-xyz' }),
            true
          ),
      },
      {
        label: 'transação (toggle)',
        foreign: () => db.toggleTransactionStatus(a.userId, b.txId),
        missing: () => db.toggleTransactionStatus(a.userId, 'tx-inexistente-xyz'),
      },
      {
        label: 'categoria',
        foreign: () =>
          db.updateCategory(a.userId, b.categoryId, {
            name: 'Outra Categoria',
            kind: 'expense',
            icon: 'tag',
          }),
        missing: () =>
          db.updateCategory(a.userId, 'cat-inexistente-xyz', {
            name: 'Outra Categoria',
            kind: 'expense',
            icon: 'tag',
          }),
      },
      {
        label: 'meta (aporte)',
        foreign: () => db.contributeGoal(a.userId, b.goalId, 1_000),
        missing: () => db.contributeGoal(a.userId, 'goal-inexistente-xyz', 1_000),
      },
    ];

    for (const { label, foreign, missing } of cases) {
      const errForeign = await expect404(foreign);
      const errMissing = await expect404(missing);
      expect(httpStatus(errForeign), label).toBe(httpStatus(errMissing));
      expect(
        errForeign instanceof Error ? errForeign.message : '',
        label
      ).toBe(errMissing instanceof Error ? errMissing.message : '');
    }
  });
});

describe('isolamento entre usuários — exclusão', () => {
  test('excluir cada entidade de B não apaga nada de B (no-op; categoria 404)', async () => {
    const beforeA = await snapshot(a.userId);
    const beforeB = await snapshot(b.userId);

    // Deletes com id alheio são no-op silencioso no código atual:
    // resolvem sem erro. O contrato travado aqui é B intacto — se um
    // dia virarem 404, este teste deve ser atualizado conscientemente.
    await db.deleteAccount(a.userId, b.accountId);
    await db.deleteCard(a.userId, b.cardId);
    await db.deleteTransaction(a.userId, b.txId);
    await db.deleteBudget(a.userId, b.budgetId);
    await db.deleteGoal(a.userId, b.goalId);
    await db.deleteSubscription(a.userId, b.subId);
    // Exceção: deleteCategory responde 404 para id alheio.
    await expect404(() => db.deleteCategory(a.userId, b.categoryId));

    // B intacto por inteiro — inclusive a transação, que continua
    // visível (não foi soft-deletada) e os registros que usam o nome
    // da categoria de B (não foram movidos para a categoria reserva).
    expect(await snapshot(b.userId)).toBe(beforeB);
    const dataB = await db.getUserData(b.userId);
    expect(must(dataB.transactions[0]).category).toBe(b.categoryName);
    expect(must(dataB.budgets[0]).category).toBe(b.categoryName);
    // E os deletes alheios não apagaram nada do próprio A.
    expect(await snapshot(a.userId)).toBe(beforeA);
  });
});

describe('isolamento entre usuários — operações', () => {
  test('toggle/contribute/payCardInvoice/restore/categoria sobre ids de B dão 404 e B fica intacto', async () => {
    const beforeA = await snapshot(a.userId);
    const beforeB = await snapshot(b.userId);

    await expect404(() => db.toggleTransactionStatus(a.userId, b.txId));
    await expect404(() => db.toggleSubscriptionStatus(a.userId, b.subId));
    await expect404(() => db.contributeGoal(a.userId, b.goalId, 50_000));
    await expect404(() => db.contributeGoal(a.userId, b.goalId, -50_000));
    // Cartão de B (fatura aberta) pago com conta de A: 404, sem baixar
    // a fatura de B nem lançar pagamento em A.
    await expect404(() =>
      db.payCardInvoice(a.userId, b.cardId, a.accountId, '2026-12-15')
    );
    // Cartão de A pago com a conta de B: 404 na conta pagadora.
    await expect404(() =>
      db.payCardInvoice(a.userId, a.cardId, b.accountId, '2026-12-15')
    );
    await expect404(() => db.restoreTransaction(a.userId, b.txId));
    await expect404(() =>
      db.updateCategory(a.userId, b.categoryId, {
        name: b.categoryName,
        kind: 'expense',
        icon: 'plane',
      })
    );
    await expect404(() => db.deleteCategory(a.userId, b.categoryId));

    expect(await snapshot(b.userId)).toBe(beforeB);
    expect(await snapshot(a.userId)).toBe(beforeA);
    // Em especial: fatura de B continua pendente e meta sem aporte.
    const dataB = await db.getUserData(b.userId);
    expect(must(dataB.transactions[0]).status).toBe('pending');
    expect(must(dataB.goals[0]).currentCents).toBe(66_600);
    expect(must(dataB.subscriptions[0]).status).toBe('active');
  });

  test('A não restaura transação soft-deletada de B; só o dono restaura', async () => {
    await db.deleteTransaction(b.userId, b.txId);
    expect((await db.getUserData(b.userId)).transactions).toHaveLength(0);

    await expect404(() => db.restoreTransaction(a.userId, b.txId));
    // Continua excluída para B depois da tentativa de A.
    expect((await db.getUserData(b.userId)).transactions).toHaveLength(0);

    const restored = await db.restoreTransaction(b.userId, b.txId);
    expect(restored.id).toBe(b.txId);
    expect((await db.getUserData(b.userId)).transactions).toHaveLength(1);
  });
});

describe('isolamento entre usuários — limpeza e reuso de id', () => {
  test('clearUserData(A) apaga só A; B fica intacto', async () => {
    const beforeB = await snapshot(b.userId);

    await db.clearUserData(a.userId);

    const dataA = await db.getUserData(a.userId);
    expect(dataA.accounts).toEqual([]);
    expect(dataA.cards).toEqual([]);
    expect(dataA.transactions).toEqual([]);
    expect(dataA.budgets).toEqual([]);
    expect(dataA.goals).toEqual([]);
    expect(dataA.subscriptions).toEqual([]);
    expect(dataA.categories).toEqual([]);
    expect(await db.listCategories(a.userId)).toEqual([]);

    expect(await snapshot(b.userId)).toBe(beforeB);
  });

  test('criar em A reusando id de B não sobrescreve B (fica só em A)', async () => {
    const beforeB = await snapshot(b.userId);

    await db.upsertAccount(
      a.userId,
      makeAccount({ id: b.accountId, name: 'Conta Cópia A' }),
      false
    );
    await db.upsertCard(
      a.userId,
      makeCard({ id: b.cardId, name: 'Cartão Cópia A' }),
      false
    );
    await db.upsertTransaction(
      a.userId,
      makeTx({ id: b.txId, title: 'Compra Cópia A', accountId: a.accountId }),
      false
    );
    await db.upsertBudget(
      a.userId,
      makeBudget({ id: b.budgetId, category: 'Cópia A', limitCents: 1 }),
      false
    );
    await db.upsertGoal(
      a.userId,
      makeGoal({ id: b.goalId, title: 'Meta Cópia A', currentCents: 0 }),
      false
    );
    await db.upsertSubscription(
      a.userId,
      makeSubscription({ id: b.subId, name: 'Assinatura Cópia A' }),
      false
    );

    // As cópias existem apenas nos dados de A, com os valores de A.
    const dataA = await db.getUserData(a.userId);
    expect(
      must(dataA.accounts.find((x) => x.id === b.accountId)).name
    ).toBe('Conta Cópia A');
    expect(must(dataA.cards.find((x) => x.id === b.cardId)).name).toBe(
      'Cartão Cópia A'
    );
    expect(
      must(dataA.transactions.find((x) => x.id === b.txId)).title
    ).toBe('Compra Cópia A');
    expect(must(dataA.goals.find((x) => x.id === b.goalId)).title).toBe(
      'Meta Cópia A'
    );
    expect(JSON.stringify(dataA)).not.toContain(TAG_B);

    // B não foi sobrescrito em nada.
    expect(await snapshot(b.userId)).toBe(beforeB);
  });

  test('categoria com o mesmo nome da de B é independente (unicidade por usuário)', async () => {
    // createCategory não aceita id (gera um novo), então o reuso aqui é
    // pelo nome: A pode ter a "mesma" categoria sem tocar na de B.
    const beforeB = await snapshot(b.userId);

    const copy = await db.createCategory(a.userId, {
      name: b.categoryName,
      kind: 'expense',
      icon: 'plane',
    });

    expect(copy.id).not.toBe(b.categoryId);
    expect((await db.listCategories(a.userId)).map((c) => c.id)).toContain(
      copy.id
    );
    expect(await snapshot(b.userId)).toBe(beforeB);
  });
});
