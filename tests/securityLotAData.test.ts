import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  emptyExistingOccurrences,
  isSaneISODateString,
  isSaneMonthKey,
  planRecurringTransactionOccurrences,
  planSubscriptionOccurrences,
} from '../src/utils/recurringOccurrences.ts';
import { isValidReconciledAt } from '../src/utils/balanceAdjustment.ts';
import { getAccountBalanceCents } from '../src/data/lumenRepository.ts';
import type { Goal, Subscription, Transaction } from '../src/types/lumen.ts';
import {
  createTestDb,
  makeAccount,
  makeCard,
  makeGoal,
  makeTx,
  must,
  seedUser,
} from './priority/helpers.ts';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Lote A — datas sãs e recorrência sem loop', () => {
  test('faixa de ano sã rejeita 0001 e 9999, aceita histórico e futuro razoável', () => {
    expect(isSaneISODateString('0001-01-01')).toBe(false);
    expect(isSaneISODateString('9999-12-31')).toBe(false);
    expect(isSaneISODateString('1899-12-31')).toBe(false);
    expect(isSaneISODateString('1900-01-01')).toBe(true);
    expect(isSaneISODateString('2026-02-29')).toBe(false);
    expect(isSaneISODateString('2028-02-29')).toBe(true);
    expect(isSaneISODateString('2100-12-31')).toBe(true);
    expect(isSaneMonthKey('0001-01')).toBe(false);
    expect(isSaneMonthKey('2026-12')).toBe(true);
  });

  test('assinatura com cobrança no ano 0001 não gera nem avança', () => {
    const sub: Subscription = {
      id: 'sub-ancient',
      name: 'Antiga',
      category: 'Assinaturas',
      amountCents: 1000,
      billingCycle: 'monthly',
      nextBillingDate: '0001-01-15',
      status: 'active',
    };
    const plan = planSubscriptionOccurrences(
      sub,
      '2026-12-18',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual([]);
    expect(plan.nextBillingDate).toBe('0001-01-15');
    expect(plan.skippedBacklog).toBe(0);
  });

  test('recorrente com raiz no ano 0001 não gera', () => {
    const root = makeTx({
      id: 'root-ancient',
      date: '0001-01-10',
      isRecurring: true,
      accountId: 'a1',
    });
    const plan = planRecurringTransactionOccurrences(
      root,
      '2026-12-18',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual([]);
    expect(plan.skippedBacklog).toBe(0);
  });

  test('backlog longo é aritmético e desconta períodos já existentes', () => {
    const sub: Subscription = {
      id: 'sub-old',
      name: 'Velha',
      category: 'Assinaturas',
      amountCents: 1000,
      billingCycle: 'monthly',
      nextBillingDate: '2020-01-15',
      status: 'active',
    };
    const existing = emptyExistingOccurrences();
    existing.periods.add('sub-old|2020-01');
    existing.periods.add('sub-old|2023-06');
    const plan = planSubscriptionOccurrences(sub, '2026-12-18', existing);
    // Vencidas: 2020-01 .. 2026-12 = 84; nasce só a última,
    // 83 anteriores menos 2 já existentes = 81 puladas.
    expect(plan.occurrenceDates).toEqual(['2026-12-15']);
    expect(plan.skippedBacklog).toBe(81);
    expect(plan.nextBillingDate).toBe('2027-01-15');
  });

  test('primeira cobrança é a própria data, mesmo com âncora maior', () => {
    const sub: Subscription = {
      id: 'sub-anchor',
      name: 'Âncora',
      category: 'Assinaturas',
      amountCents: 1000,
      billingCycle: 'monthly',
      nextBillingDate: '2026-12-10',
      billingDay: 31,
      status: 'active',
    };
    const plan = planSubscriptionOccurrences(
      sub,
      '2026-12-15',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual(['2026-12-10']);
    expect(plan.nextBillingDate).toBe('2027-01-31');
  });

  test('reconciledAt só aceita timestamp real na faixa sã', () => {
    expect(isValidReconciledAt('2026-12-18T12:00:00.000Z')).toBe(true);
    expect(isValidReconciledAt('2026-12-18T12:00:00-03:00')).toBe(true);
    expect(isValidReconciledAt('9999-99-99T99:99:99')).toBe(false);
    expect(isValidReconciledAt('2026-02-30T12:00:00Z')).toBe(false);
    expect(isValidReconciledAt('2026-12-18T24:00:00Z')).toBe(false);
    expect(isValidReconciledAt('0001-01-01T00:00:00Z')).toBe(false);
    expect(isValidReconciledAt('ontem')).toBe(false);
    expect(isValidReconciledAt(123)).toBe(false);
  });
});

describe('Lote A — aporte/desfazer concorrente não debita 2×', () => {
  test('dois aportes simultâneos debitando conta: um aplica, outro 409', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 200_000 });
    await db.upsertAccount(user, account, false);
    await db.upsertGoal(
      user,
      makeGoal({ id: 'goal-race', currentCents: 0 }),
      false
    );

    const results = await Promise.allSettled([
      db.contributeGoal(user, 'goal-race', 50_000, {
        accountId: account.id,
        date: '2026-12-18',
      }),
      db.contributeGoal(user, 'goal-race', 50_000, {
        accountId: account.id,
        date: '2026-12-18',
      }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(
      (failed[0] as PromiseRejectedResult).reason
    ).toMatchObject({ statusCode: 409 });

    const data = await db.getUserData(user);
    expect(data.goals[0]?.currentCents).toBe(50_000);
    expect(getAccountBalanceCents(account, data.transactions)).toBe(150_000);
    expect(data.goalContributions).toHaveLength(1);
  });

  test('dois Desfazer simultâneos: decrementa e devolve uma vez só', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 200_000 });
    await db.upsertAccount(user, account, false);
    await db.upsertGoal(
      user,
      makeGoal({ id: 'goal-undo', currentCents: 0 }),
      false
    );
    const contribution = await db.contributeGoal(user, 'goal-undo', 40_000, {
      accountId: account.id,
      date: '2026-12-18',
    });

    const results = await Promise.allSettled([
      db.undoGoalContribution(
        user,
        'goal-undo',
        must(contribution.contributionId)
      ),
      db.undoGoalContribution(
        user,
        'goal-undo',
        must(contribution.contributionId)
      ),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);

    const data = await db.getUserData(user);
    expect(data.goals[0]?.currentCents).toBe(0);
    expect(getAccountBalanceCents(account, data.transactions)).toBe(200_000);
    // Sequencial depois continua idempotente.
    const again = await db.undoGoalContribution(
      user,
      'goal-undo',
      must(contribution.contributionId)
    );
    expect(again.appliedCents).toBe(0);
  });

  test('meta vinculada a conta inexistente/alheia é 400; data alvo insana é 400', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    await expect(
      db.upsertGoal(
        user,
        makeGoal({ id: 'g1', linkedAccountId: 'acc-de-outra-pessoa' }),
        false
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.upsertGoal(user, makeGoal({ id: 'g2', targetDate: '9999-01-01' }), false)
    ).rejects.toMatchObject({ statusCode: 400 });
    const account = makeAccount();
    await db.upsertAccount(user, account, false);
    await db.upsertGoal(
      user,
      makeGoal({ id: 'g3', linkedAccountId: account.id, currentCents: 0 }),
      false
    );
    await expect(
      db.contributeGoal(user, 'g3', 1000, { date: '0001-01-01' })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Lote A — fatura, cascata e lote', () => {
  test('pagar fatura com conta soft-deleted é 404 e não debita', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 500_000 });
    const card = makeCard({ closingDay: 10, dueDay: 17 });
    await db.upsertAccount(user, account, false);
    await db.upsertCard(user, card, false);
    await db.upsertTransaction(
      user,
      makeTx({
        id: 'card-pending',
        accountId: '',
        cardId: card.id,
        amountCents: 30_000,
        date: '2026-12-05',
        status: 'pending',
      }),
      false
    );
    await db.deleteAccount(user, account.id);
    await expect(
      db.payCardInvoice(user, card.id, account.id, '2026-12-18')
    ).rejects.toMatchObject({ statusCode: 404 });
    const raw = db.getLocalData(user);
    expect(
      raw.transactions.find((t) => t.id === 'card-pending')?.status
    ).toBe('pending');
  });

  test('retry de exclusão de conta completa cascata parcial com mesmo timestamp', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(user, account, false);
    await db.upsertTransaction(
      user,
      makeTx({ id: 'tx-a', accountId: account.id }),
      false
    );
    await db.upsertTransaction(
      user,
      makeTx({ id: 'tx-b', accountId: account.id }),
      false
    );
    await db.deleteAccount(user, account.id);
    // Simula falha no meio: um lançamento voltou a ficar visível
    // com a conta já excluída.
    const raw = db.getLocalData(user);
    const cascadeAt = raw.accounts[0]?.deletedAt;
    expect(cascadeAt).toBeTruthy();
    delete must(raw.transactions.find((t) => t.id === 'tx-b')).deletedAt;

    await db.deleteAccount(user, account.id);
    const after = db.getLocalData(user);
    expect(after.transactions.find((t) => t.id === 'tx-b')?.deletedAt).toBe(
      cascadeAt
    );
    // Desfazer restaura o conjunto inteiro.
    await db.restoreAccount(user, account.id);
    const data = await db.getUserData(user);
    expect(data.transactions.map((t) => t.id).sort()).toEqual(['tx-a', 'tx-b']);
  });

  test('ação em lote atômica: paga, recategoriza, exclui e guarda grupo/split', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(user, account, false);
    const a = makeTx({
      id: 'bulk-a',
      accountId: account.id,
      status: 'pending',
      title: 'Original A',
    });
    const b = makeTx({ id: 'bulk-b', accountId: account.id, status: 'pending' });
    await db.upsertTransaction(user, a, false);
    await db.upsertTransaction(user, b, false);

    const paid = await db.bulkTransactionActionAtomic(
      user,
      [a.id, b.id, a.id],
      'paid'
    );
    expect(paid.affectedIds).toHaveLength(2);
    expect(paid.transactions.every((t) => t.status === 'paid')).toBe(true);
    expect(paid.transactions.find((t) => t.id === a.id)?.title).toBe(
      'Original A'
    );

    const recategorized = await db.bulkTransactionActionAtomic(
      user,
      [a.id],
      'recategorize',
      'Transporte'
    );
    expect(recategorized.transactions[0]?.category).toBe('Transporte');

    await db.upsertTransaction(
      user,
      makeTx({
        id: 'bulk-inst',
        accountId: account.id,
        installmentCurrent: 1,
        installmentTotal: 3,
        installmentGroupId: 'grp-bulk',
      }),
      false
    );
    await expect(
      db.bulkTransactionActionAtomic(user, ['bulk-inst'], 'delete')
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.bulkTransactionActionAtomic(
        user,
        Array.from({ length: 501 }, (_, i) => `tx-${i}`),
        'paid'
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    const deleted = await db.bulkTransactionActionAtomic(
      user,
      [a.id, b.id],
      'delete'
    );
    expect(deleted.affectedIds.sort()).toEqual([a.id, b.id].sort());
    const data = await db.getUserData(user);
    expect(data.transactions.map((t) => t.id)).toEqual(['bulk-inst']);
  });

  test('ajuste de saldo com data inválida é 400', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(user, account, false);
    await expect(
      db.adjustAccountBalance(user, account.id, 123_456, '0001-01-01')
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.adjustAccountBalance(user, account.id, 123_456, '2026-02-30')
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  test('lançamento com data/reconciledAt/parcela incoerente é 400 no banco', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(user, account, false);
    const base: Transaction = makeTx({ accountId: account.id });
    await expect(
      db.upsertTransaction(user, { ...base, id: 'x1', date: '9999-01-01' }, false)
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.upsertTransaction(
        user,
        { ...base, id: 'x2', reconciledAt: '9999-99-99T99:99:99' },
        false
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.upsertTransaction(
        user,
        { ...base, id: 'x3', installmentCurrent: 5, installmentTotal: 3 },
        false
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.upsertTransaction(
        user,
        { ...base, id: 'x4', installmentCurrent: 2 },
        false
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      db.upsertTransaction(
        user,
        {
          ...base,
          id: 'x5',
          type: 'transfer',
          targetAccountId: account.id,
          installmentCurrent: 1,
          installmentTotal: 3,
        },
        false
      )
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('Lote A — garantias nos modos PG/REST (código-fonte)', () => {
  test('excluir conta e limpar dados apagam o backup de duplicados', () => {
    const profile = read('server/db/usersProfile.ts');
    const data = read('server/db/data.ts');
    for (const source of [profile, data]) {
      expect(source).toContain('lumen_budgets_duplicates_backup');
      // PG confere existência antes (não aborta a transação) e o
      // REST tolera tabela ausente pré-014.
      expect(source).toContain('to_regclass');
      expect(source).toContain('PGRST205');
    }
  });

  test('fatura REST pagina pendentes, baixa em lotes e trata erro de reversão', () => {
    const invoice = read('server/db/cardsInvoice.ts');
    expect(invoice).toContain('.range(from, from + 999)');
    expect(invoice).toContain('revertOrThrow');
    expect(invoice).toContain(
      'Não foi possível reverter a baixa da fatura'
    );
    // Conta/cartão soft-deleted barrados nos três modos.
    expect(invoice).toContain('deleted_at');
    expect(invoice).toContain('!a.deletedAt');
    expect(invoice).toContain('!c.deletedAt');
  });

  test('aporte usa claim CAS antes de debitar; desfazer reivindica a reversão', () => {
    const goals = read('server/db/goals.ts');
    expect(goals).toContain('claimGoalCurrent');
    expect(goals).toContain("eq('current_cents', expected.currentCents)");
    expect(goals).toContain("eq('updated_at', String(expected.updatedAt))");
    expect(goals).toContain(".is('reversed_at', null)");
    expect(goals).toContain('409');
  });

  test('toggle CAS sem linha afetada responde 409', () => {
    const crud = read('server/db/transactionsCrud.ts');
    expect(crud).toContain('O lançamento mudou durante a operação');
  });

  test('rotas: restore com teto, assinatura XOR, lote atômico', () => {
    const transactions = read('server/routes/transactions.ts');
    expect(transactions).toContain(
      'Muitos lançamentos para restaurar de uma vez (máximo 500).'
    );
    expect(transactions).toContain('bulkTransactionActionAtomic');
    const subscriptions = read('server/routes/subscriptions.ts');
    expect(subscriptions).toContain(
      'Escolha só a conta ou só o cartão da assinatura, não os dois.'
    );
  });

  test('meta vinculada validada na rota e no banco', () => {
    expect(read('server/routes/goals.ts')).toContain(
      'Conta vinculada não encontrada.'
    );
    expect(read('server/db/goals.ts')).toContain(
      'assertLinkedAccountAvailable'
    );
    const goal: Goal = makeGoal();
    expect(goal.targetDate).toBe('2027-12-31');
  });
});
