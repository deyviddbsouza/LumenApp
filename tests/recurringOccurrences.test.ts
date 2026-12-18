import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  addMonthsAnchored,
  buildSubscriptionTransaction,
  collectExistingOccurrences,
  emptyExistingOccurrences,
  MAX_CATCHUP_OCCURRENCES,
  planRecurringTransactionOccurrences,
  planSubscriptionOccurrences,
} from '../src/utils/recurringOccurrences';
import type { Subscription, Transaction } from '../src/types/lumen';
import {
  createTestDb,
  makeAccount,
  makeCard,
  makeSubscription,
  makeTx,
  must,
  seedUser,
} from './priority/helpers.ts';

const sub = (overrides: Partial<Subscription> = {}): Subscription => ({
  id: 'sub-1',
  name: 'Streaming',
  category: 'Assinaturas',
  amountCents: 3_990,
  billingCycle: 'monthly',
  nextBillingDate: '2026-10-03',
  status: 'active',
  ...overrides,
});

describe('ocorrências — planejamento puro', () => {
  test('vencida gera pendentes atrasadas e avança até ficar futura', () => {
    const plan = planSubscriptionOccurrences(
      sub(),
      '2026-12-17',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual([
      '2026-10-03',
      '2026-11-03',
      '2026-12-03',
    ]);
    expect(plan.nextBillingDate).toBe('2027-01-03');
    expect(plan.capped).toBe(false);
  });

  test('vence hoje gera; futura não gera nem avança', () => {
    expect(
      planSubscriptionOccurrences(
        sub({ nextBillingDate: '2026-12-17' }),
        '2026-12-17',
        emptyExistingOccurrences()
      ).occurrenceDates
    ).toEqual(['2026-12-17']);
    const future = planSubscriptionOccurrences(
      sub({ nextBillingDate: '2026-12-20' }),
      '2026-12-17',
      emptyExistingOccurrences()
    );
    expect(future.occurrenceDates).toEqual([]);
    expect(future.nextBillingDate).toBe('2026-12-20');
  });

  test('pausada não gera nem avança', () => {
    const plan = planSubscriptionOccurrences(
      sub({ status: 'canceled' }),
      '2026-12-17',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual([]);
    expect(plan.nextBillingDate).toBe('2026-10-03');
  });

  test('dia 31: fevereiro clampado e março volta ao 31 (âncora)', () => {
    expect(addMonthsAnchored('2027-01-31', 1, 31)).toBe('2027-02-28');
    expect(addMonthsAnchored('2027-02-28', 1, 31)).toBe('2027-03-31');
    expect(addMonthsAnchored('2028-01-31', 1, 31)).toBe('2028-02-29');
    const plan = planSubscriptionOccurrences(
      sub({ nextBillingDate: '2027-01-31', billingDay: 31 }),
      '2027-03-31',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
    expect(plan.nextBillingDate).toBe('2027-04-30');
  });

  test('anual avança 12 meses e virada de ano funciona', () => {
    const plan = planSubscriptionOccurrences(
      sub({ billingCycle: 'yearly', nextBillingDate: '2025-12-20' }),
      '2026-12-17',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual(['2025-12-20']);
    expect(plan.nextBillingDate).toBe('2026-12-20');
  });

  test('teto de recuperação para e continua na próxima geração', () => {
    const plan = planSubscriptionOccurrences(
      sub({ nextBillingDate: '2020-01-10' }),
      '2026-12-17',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toHaveLength(MAX_CATCHUP_OCCURRENCES);
    expect(plan.capped).toBe(true);
    expect(plan.nextBillingDate <= '2026-12-17').toBe(true);
  });

  test('existente não duplica, mas a data avança mesmo assim', () => {
    const existing = collectExistingOccurrences(
      [
        buildSubscriptionTransaction(sub(), '2026-10-03', 'tx-a'),
        buildSubscriptionTransaction(sub(), '2026-11-03', 'tx-b'),
      ],
      new Map([['sub-1', 'monthly']])
    );
    const plan = planSubscriptionOccurrences(sub(), '2026-12-17', existing);
    expect(plan.occurrenceDates).toEqual(['2026-12-03']);
    expect(plan.nextBillingDate).toBe('2027-01-03');
  });

  test('recorrente mensal: raiz é a 1ª, gera as seguintes pendentes', () => {
    const root: Transaction = {
      id: 'tx-salario',
      title: 'Salário',
      amountCents: 650_000,
      type: 'income',
      category: 'Salário',
      accountId: 'acc-1',
      date: '2026-10-05',
      status: 'paid',
      isRecurring: true,
    };
    const plan = planRecurringTransactionOccurrences(
      root,
      '2026-12-17',
      emptyExistingOccurrences()
    );
    expect(plan.occurrenceDates).toEqual(['2026-11-05', '2026-12-05']);
    // Gerada (com fonte) não é raiz; parcelada também não.
    expect(
      planRecurringTransactionOccurrences(
        { ...root, recurrenceSourceId: 'outra' },
        '2026-12-17',
        emptyExistingOccurrences()
      ).occurrenceDates
    ).toEqual([]);
    expect(
      planRecurringTransactionOccurrences(
        { ...root, installmentTotal: 12 },
        '2026-12-17',
        emptyExistingOccurrences()
      ).occurrenceDates
    ).toEqual([]);
  });
});

describe('ocorrências — geração no servidor (local)', () => {
  test('carregar gera pendentes, avança Renova e é idempotente', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(userId, account, false);
    const saved = await db.upsertSubscription(
      userId,
      makeSubscription({
        accountId: account.id,
        nextBillingDate: '2026-10-03',
      }),
      false
    );

    const first = await db.getUserData(userId, '2026-12-17');
    const generated = first.transactions.filter(
      (t) => t.recurrenceSourceId === saved.id
    );
    expect(generated.map((t) => t.date).sort()).toEqual([
      '2026-10-03',
      '2026-11-03',
      '2026-12-03',
    ]);
    expect(generated.every((t) => t.status === 'pending')).toBe(true);
    expect(generated.every((t) => t.amountCents === 3_990)).toBe(true);
    expect(first.generatedOccurrences?.count).toBe(3);
    expect(must(first.subscriptions[0]).nextBillingDate).toBe('2027-01-03');

    // Segundo carregamento (outro aparelho/sessão): nada duplica.
    const second = await db.getUserData(userId, '2026-12-17');
    expect(
      second.transactions.filter((t) => t.recurrenceSourceId === saved.id)
    ).toHaveLength(3);
    expect(second.generatedOccurrences).toBeUndefined();
  });

  test('excluir o gerado não regenera a mesma ocorrência', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const saved = await db.upsertSubscription(
      userId,
      makeSubscription({ nextBillingDate: '2026-12-03' }),
      false
    );
    const first = await db.getUserData(userId, '2026-12-17');
    const generated = must(
      first.transactions.find((t) => t.recurrenceSourceId === saved.id)
    );
    await db.deleteTransaction(userId, generated.id);
    // Mesmo se a data voltasse a vencer (edição), a ocorrência
    // excluída não renasce: a chave sobrevive ao soft delete.
    await db.upsertSubscription(
      userId,
      { ...saved, nextBillingDate: '2026-12-03' },
      true
    );
    const second = await db.getUserData(userId, '2026-12-17');
    expect(
      second.transactions.filter((t) => t.recurrenceSourceId === saved.id)
    ).toHaveLength(0);
    expect(must(second.subscriptions[0]).nextBillingDate).toBe('2027-01-03');
  });

  test('pausada não gera; reativar gera as atrasadas pendentes', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const saved = await db.upsertSubscription(
      userId,
      makeSubscription({ nextBillingDate: '2026-11-03', status: 'canceled' }),
      false
    );
    const paused = await db.getUserData(userId, '2026-12-17');
    expect(paused.transactions).toHaveLength(0);
    expect(must(paused.subscriptions[0]).nextBillingDate).toBe('2026-11-03');

    await db.toggleSubscriptionStatus(userId, saved.id);
    const active = await db.getUserData(userId, '2026-12-17');
    expect(
      active.transactions
        .filter((t) => t.recurrenceSourceId === saved.id)
        .map((t) => t.date)
        .sort()
    ).toEqual(['2026-11-03', '2026-12-03']);
  });

  test('editar valor afeta futuras, não reescreve geradas; excluir assinatura mantém geradas', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const saved = await db.upsertSubscription(
      userId,
      makeSubscription({ nextBillingDate: '2026-12-03', amountCents: 3_990 }),
      false
    );
    await db.getUserData(userId, '2026-12-17');
    await db.upsertSubscription(
      userId,
      { ...saved, amountCents: 4_990, nextBillingDate: '2027-01-03' },
      true
    );
    const afterEdit = await db.getUserData(userId, '2027-01-03');
    const rows = afterEdit.transactions
      .filter((t) => t.recurrenceSourceId === saved.id)
      .sort((a, b) => a.date.localeCompare(b.date));
    expect(rows.map((t) => [t.date, t.amountCents])).toEqual([
      ['2026-12-03', 3_990],
      ['2027-01-03', 4_990],
    ]);

    await db.deleteSubscription(userId, saved.id);
    const afterDelete = await db.getUserData(userId, '2027-02-03');
    expect(afterDelete.subscriptions).toHaveLength(0);
    expect(
      afterDelete.transactions.filter(
        (t) => t.recurrenceSourceId === saved.id
      )
    ).toHaveLength(2);
  });

  test('cartão: ocorrência nasce pendente no cartão (fatura do ciclo)', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const card = makeCard();
    await db.upsertCard(userId, card, false);
    const saved = await db.upsertSubscription(
      userId,
      makeSubscription({ cardId: card.id, nextBillingDate: '2026-12-10' }),
      false
    );
    const data = await db.getUserData(userId, '2026-12-17');
    const generated = must(
      data.transactions.find((t) => t.recurrenceSourceId === saved.id)
    );
    expect(generated.cardId).toBe(card.id);
    expect(generated.status).toBe('pending');
  });

  test('recorrente mensal (salário) gera pendentes e não duplica', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(userId, account, false);
    const root = makeTx({
      title: 'Salário',
      type: 'income',
      category: 'Salário',
      accountId: account.id,
      date: '2026-10-05',
      status: 'paid',
      isRecurring: true,
    });
    await db.upsertTransaction(userId, root, false);

    const first = await db.getUserData(userId, '2026-12-17');
    const generated = first.transactions
      .filter((t) => t.recurrenceSourceId === root.id)
      .sort((a, b) => a.date.localeCompare(b.date));
    expect(generated.map((t) => t.date)).toEqual(['2026-11-05', '2026-12-05']);
    expect(generated.every((t) => t.status === 'pending')).toBe(true);
    expect(generated.every((t) => t.type === 'income')).toBe(true);

    const second = await db.getUserData(userId, '2026-12-17');
    expect(
      second.transactions.filter((t) => t.recurrenceSourceId === root.id)
    ).toHaveLength(2);
  });

  test('migração 012 preparada com chave única e billing_day', () => {
    const sql = readFileSync(
      new URL(
        '../supabase/migrations/012_lumen_recurring_occurrences.sql',
        import.meta.url
      ),
      'utf8'
    );
    expect(sql).toContain('recurrence_source_id');
    expect(sql).toContain('CREATE UNIQUE INDEX');
    expect(sql).toContain('billing_day');
    expect(sql).toContain('NÃO APLICADA');
  });
});
