import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import {
  captureError,
  createFileTestDb,
  createTestDb,
  httpStatus,
  makeAccount,
  makeSubscription,
  makeTx,
  must,
  reopenFileTestDb,
  seedUser,
} from './priority/helpers';
import {
  buildReminders,
  DEFAULT_REMINDER_PREFS,
  type ReminderInput,
} from '../src/utils/reminders';
import {
  getReconciledBalanceCents,
  isBalanceAdjustmentTx,
} from '../src/utils/balanceAdjustment';
import {
  applyTransactionFilters,
  DEFAULT_TRANSACTION_FILTERS,
  parsePersistedTransactionFilters,
  summarizeTransactions,
} from '../src/utils/transactionsList';
import { budgetSpentCents } from '../src/utils/planningInsights';
import type {
  Account,
  CreditCard,
  Subscription,
  Transaction,
} from '../src/types/lumen';

/**
 * Lote Contas, cartões e lembretes:
 * 1. soft delete em cascata + Desfazer (ids) + purge + geração pausada;
 * 2. lembretes novos (renovação, saldo projetado, limite do cartão);
 * 3. ajuste de saldo como lançamento datado;
 * 4. conferido com o extrato (persiste, filtra, saldo conferido).
 */

function mustOne<T>(value: T | undefined, label = 'item'): T {
  return must(value, label);
}

const TODAY = '2026-12-14';

function reminderInput(partial: Partial<ReminderInput>): ReminderInput {
  return {
    cards: [],
    transactions: [],
    budgets: [],
    prefs: { ...DEFAULT_REMINDER_PREFS },
    today: TODAY,
    ...partial,
  };
}

function sub(partial: Partial<Subscription>): Subscription {
  return {
    id: 'sub-1',
    name: 'Streaming',
    category: 'Assinaturas',
    amountCents: 4_990,
    billingCycle: 'monthly',
    nextBillingDate: '2026-12-16',
    status: 'active',
    ...partial,
  };
}

function card(partial: Partial<CreditCard>): CreditCard {
  return {
    id: 'card-1',
    name: 'Ultravioleta',
    issuer: 'Nubank',
    lastFour: '1234',
    limitCents: 100_000,
    closingDay: 28,
    dueDay: 5,
    network: 'Mastercard',
    ...partial,
  };
}

function account(partial: Partial<Account>): Account {
  return {
    id: 'acc-1',
    name: 'Conta',
    institution: 'Banco',
    kind: 'checking',
    initialBalanceCents: 10_000,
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
    date: '2026-12-10',
    status: 'paid',
    ...partial,
  };
}

describe('lembrete: assinatura a renovar', () => {
  test('agrupa cobranças em 0–3 dias num aviso só, com total e próxima data', () => {
    const reminders = buildReminders(
      reminderInput({
        subscriptions: [
          sub({ id: 's1', name: 'Streaming', nextBillingDate: '2026-12-14' }),
          sub({
            id: 's2',
            name: 'Música',
            amountCents: 2_190,
            nextBillingDate: '2026-12-17',
          }),
          sub({ id: 's3', name: 'Longe', nextBillingDate: '2026-12-18' }),
          sub({
            id: 's4',
            name: 'Cancelada',
            nextBillingDate: '2026-12-15',
            status: 'canceled',
          }),
          sub({ id: 's5', name: 'Vencida', nextBillingDate: '2026-12-10' }),
        ],
      })
    );
    const renewal = reminders.filter((r) => r.kind === 'subscription-renewal');
    expect(renewal).toHaveLength(1);
    const first = mustOne(renewal[0]);
    expect(first.count).toBe(2);
    expect(first.amountCents).toBe(4_990 + 2_190);
    expect(first.dueDate).toBe('2026-12-14');
    expect(first.daysUntilDue).toBe(0);
    expect(first.target).toBe('accounts');
  });

  test('uma só mostra o nome; toggle desligado não avisa', () => {
    const one = buildReminders(
      reminderInput({ subscriptions: [sub({ nextBillingDate: '2026-12-17' })] })
    );
    const renewal = mustOne(
      one.find((r) => r.kind === 'subscription-renewal')
    );
    expect(renewal.singleTitle).toBe('Streaming');
    expect(renewal.daysUntilDue).toBe(3);

    const off = buildReminders(
      reminderInput({
        subscriptions: [sub({})],
        prefs: { ...DEFAULT_REMINDER_PREFS, 'subscription-renewal': false },
      })
    );
    expect(off.some((r) => r.kind === 'subscription-renewal')).toBe(false);
  });
});

describe('lembrete: cartão perto do limite', () => {
  const purchase = (amountCents: number, date = '2026-12-10', id = 'p1') =>
    tx({
      id,
      accountId: '',
      cardId: 'card-1',
      amountCents,
      date,
      status: 'pending',
    });

  test('79% não avisa, 80% avisa atenção, 100% é perigo', () => {
    const at = (amount: number) =>
      buildReminders(
        reminderInput({ cards: [card({})], transactions: [purchase(amount)] })
      ).find((r) => r.kind === 'card-limit');
    expect(at(79_000)).toBeUndefined();
    const warn = mustOne(at(80_000));
    expect(warn.percent).toBe(80);
    expect(warn.severity).toBe('warning');
    expect(warn.amountCents).toBe(80_000);
    expect(warn.limitCents).toBe(100_000);
    expect(warn.target).toBe('accounts');
    const danger = mustOne(at(100_000));
    expect(danger.percent).toBe(100);
    expect(danger.severity).toBe('danger');
  });

  test('parcelas futuras contam no comprometido', () => {
    const reminders = buildReminders(
      reminderInput({
        cards: [card({})],
        transactions: [
          purchase(50_000),
          purchase(40_000, '2027-01-10', 'p2'),
        ],
      })
    );
    const limit = mustOne(reminders.find((r) => r.kind === 'card-limit'));
    expect(limit.amountCents).toBe(90_000);
    expect(limit.percent).toBe(90);
  });

  test('toggle desligado não avisa', () => {
    const reminders = buildReminders(
      reminderInput({
        cards: [card({})],
        transactions: [purchase(95_000)],
        prefs: { ...DEFAULT_REMINDER_PREFS, 'card-limit': false },
      })
    );
    expect(reminders.some((r) => r.kind === 'card-limit')).toBe(false);
  });
});

describe('lembrete: saldo projetado negativo', () => {
  test('pendente maior que o saldo avisa com pior valor e data', () => {
    const reminders = buildReminders(
      reminderInput({
        accounts: [account({ initialBalanceCents: 10_000 })],
        transactions: [
          tx({
            id: 'pend',
            amountCents: 15_000,
            date: '2026-12-20',
            status: 'pending',
          }),
        ],
      })
    );
    const projected = mustOne(
      reminders.find((r) => r.kind === 'negative-projected-balance')
    );
    expect(projected.amountCents).toBe(-5_000);
    expect(projected.projectedDate).toBe('2026-12-20');
    expect(projected.severity).toBe('danger');
    expect(projected.target).toBe('overview');
  });

  test('receita pendente antes da despesa cobre: sem aviso', () => {
    const reminders = buildReminders(
      reminderInput({
        accounts: [account({ initialBalanceCents: 10_000 })],
        transactions: [
          tx({
            id: 'in',
            type: 'income',
            amountCents: 20_000,
            date: '2026-12-18',
            status: 'pending',
          }),
          tx({
            id: 'out',
            amountCents: 15_000,
            date: '2026-12-20',
            status: 'pending',
          }),
        ],
      })
    );
    expect(
      reminders.some((r) => r.kind === 'negative-projected-balance')
    ).toBe(false);
  });

  test('fatura atual e próxima entram nos vencimentos dos ciclos', () => {
    // Fecha 28, vence 5: compra de 20/11 está na fatura que venceu
    // 05/12 (evento hoje). Compra de 10/12 é do ciclo seguinte, que
    // vence 05/01 — dentro do horizonte de 30 dias, também debita.
    const reminders = buildReminders(
      reminderInput({
        accounts: [account({ initialBalanceCents: 10_000 })],
        cards: [card({ limitCents: 500_000 })],
        transactions: [
          tx({
            id: 'old',
            accountId: '',
            cardId: 'card-1',
            amountCents: 30_000,
            date: '2026-11-20',
            status: 'pending',
          }),
          tx({
            id: 'new',
            accountId: '',
            cardId: 'card-1',
            amountCents: 90_000,
            date: '2026-12-10',
            status: 'pending',
          }),
        ],
      })
    );
    const projected = mustOne(
      reminders.find((r) => r.kind === 'negative-projected-balance')
    );
    expect(projected.amountCents).toBe(-110_000);
    expect(projected.projectedDate).toBe('2027-01-05');
  });

  test('assinatura futura entra em conta e no cartão; vencida sem geração conta uma vez', () => {
    const base = {
      accounts: [account({ initialBalanceCents: 10_000 })],
    };
    const inAccount = buildReminders(
      reminderInput({
        ...base,
        subscriptions: [
          sub({ amountCents: 15_000, nextBillingDate: '2026-12-20', accountId: 'acc-1' }),
        ],
      })
    );
    expect(
      inAccount.some((r) => r.kind === 'negative-projected-balance')
    ).toBe(true);

    // No cartão: cobrança 20/12 cai no ciclo que fecha 28/12 e
    // vence 05/01, dentro do horizonte — debita na projeção.
    const onCard = buildReminders(
      reminderInput({
        ...base,
        cards: [card({ limitCents: 500_000 })],
        subscriptions: [
          sub({ amountCents: 15_000, nextBillingDate: '2026-12-20', cardId: 'card-1' }),
        ],
      })
    );
    expect(onCard.some((r) => r.kind === 'negative-projected-balance')).toBe(
      true
    );

    // Vencida sem pendente gerado: aparece uma vez (não some).
    const overdue = buildReminders(
      reminderInput({
        ...base,
        subscriptions: [
          sub({ amountCents: 15_000, nextBillingDate: '2026-12-10', accountId: 'acc-1' }),
        ],
      })
    );
    expect(overdue.some((r) => r.kind === 'negative-projected-balance')).toBe(
      true
    );

    // Vencida COM pendente gerado: conta uma vez só, pelo pendente.
    const generated = buildReminders(
      reminderInput({
        accounts: [account({ initialBalanceCents: 40_000 })],
        transactions: [
          tx({
            id: 'gerado',
            amountCents: 15_000,
            date: '2026-12-10',
            status: 'pending',
            recurrenceSourceId: 'sub-1',
            recurrenceOccurrenceDate: '2026-12-10',
          }),
        ],
        subscriptions: [
          sub({ amountCents: 15_000, nextBillingDate: '2026-12-10', accountId: 'acc-1' }),
        ],
      })
    );
    expect(
      generated.some((r) => r.kind === 'negative-projected-balance')
    ).toBe(false);
  });

  test('toggle desligado não avisa; sem contas não projeta', () => {
    const off = buildReminders(
      reminderInput({
        accounts: [account({ initialBalanceCents: 0 })],
        transactions: [
          tx({ amountCents: 5_000, date: '2026-12-20', status: 'pending' }),
        ],
        prefs: {
          ...DEFAULT_REMINDER_PREFS,
          'negative-projected-balance': false,
        },
      })
    );
    expect(off.some((r) => r.kind === 'negative-projected-balance')).toBe(
      false
    );
    const noAccounts = buildReminders(
      reminderInput({
        transactions: [
          tx({ amountCents: 5_000, date: '2026-12-20', status: 'pending' }),
        ],
      })
    );
    expect(
      noAccounts.some((r) => r.kind === 'negative-projected-balance')
    ).toBe(false);
  });
});

describe('ajuste de saldo como lançamento', () => {
  test('cria lançamento datado pela diferença sem tocar no saldo inicial', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const acc = makeAccount({ initialBalanceCents: 100_000 });
    await db.upsertAccount(uid, acc, false);
    await db.upsertTransaction(
      uid,
      makeTx({ accountId: acc.id, amountCents: 20_000 }),
      false
    );
    // Saldo atual: 80.000. Alvo: 75.000 → ajuste de -5.000.
    const { transaction, balanceCents } = await db.adjustAccountBalance(
      uid,
      acc.id,
      75_000,
      '2026-12-14'
    );
    expect(balanceCents).toBe(75_000);
    const adjustment = mustOne(transaction ?? undefined, 'ajuste');
    expect(adjustment.title).toBe('Ajuste de saldo');
    expect(adjustment.type).toBe('expense');
    expect(adjustment.amountCents).toBe(5_000);
    expect(adjustment.status).toBe('paid');
    expect(adjustment.date).toBe('2026-12-14');
    expect(adjustment.isBalanceAdjustment).toBe(true);
    expect(adjustment.reconciledAt).toBeTruthy();

    const data = await db.getUserData(uid);
    expect(mustOne(data.accounts[0]).initialBalanceCents).toBe(100_000);
    expect(data.transactions.some((t) => t.id === adjustment.id)).toBe(true);
  });

  test('delta zero não cria lançamento; alvo maior vira receita de ajuste', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const acc = makeAccount({ initialBalanceCents: 50_000 });
    await db.upsertAccount(uid, acc, false);

    const same = await db.adjustAccountBalance(uid, acc.id, 50_000, TODAY);
    expect(same.transaction).toBeNull();
    expect(same.balanceCents).toBe(50_000);

    const up = await db.adjustAccountBalance(uid, acc.id, 62_500, TODAY);
    expect(mustOne(up.transaction ?? undefined).type).toBe('income');
    expect(mustOne(up.transaction ?? undefined).amountCents).toBe(12_500);
    expect(up.balanceCents).toBe(62_500);
  });

  test('excluir o ajuste desfaz o efeito; editar mantém a flag', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const acc = makeAccount({ initialBalanceCents: 50_000 });
    await db.upsertAccount(uid, acc, false);
    const { transaction } = await db.adjustAccountBalance(
      uid,
      acc.id,
      40_000,
      TODAY
    );
    const adjustment = mustOne(transaction ?? undefined);

    // Editar sem mandar a flag: servidor preserva.
    const edited = await db.upsertTransaction(
      uid,
      { ...adjustment, amountCents: 8_000, isBalanceAdjustment: undefined },
      true
    );
    expect(edited.isBalanceAdjustment).toBe(true);
    let data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(1);

    await db.deleteTransaction(uid, adjustment.id);
    data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(0);
    const again = await db.adjustAccountBalance(uid, acc.id, 50_000, TODAY);
    expect(again.transaction).toBeNull();
    expect(again.balanceCents).toBe(50_000);
  });

  test('ajuste fica fora de receitas/despesas do resumo e do orçamento', () => {
    const adjustment = tx({
      id: 'adj',
      title: 'Ajuste de saldo',
      category: 'Ajuste de saldo',
      amountCents: 5_000,
      isBalanceAdjustment: true,
    });
    const normal = tx({ id: 'n1', amountCents: 10_000 });
    const totals = summarizeTransactions([adjustment, normal]);
    expect(totals.expenseCents).toBe(10_000);
    expect(totals.count).toBe(2);
    expect(
      budgetSpentCents(
        { category: 'Ajuste de saldo' },
        '2026-12',
        [adjustment, normal]
      )
    ).toBe(0);
    expect(isBalanceAdjustmentTx(adjustment)).toBe(true);
    expect(isBalanceAdjustmentTx(normal)).toBe(false);
  });

  test('conta inexistente ou excluída é 404', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const err = await captureError(() =>
      db.adjustAccountBalance(uid, 'acc_x', 1_000, TODAY)
    );
    expect(httpStatus(err)).toBe(404);
  });
});

describe('conferido com o extrato', () => {
  test('marca, persiste, desmarca; grupo dividido inteiro', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const acc = makeAccount();
    await db.upsertAccount(uid, acc, false);
    const partA = makeTx({
      accountId: acc.id,
      amountCents: 6_000,
      splitGroupId: 'split-1',
    });
    const partB = makeTx({
      accountId: acc.id,
      amountCents: 4_000,
      splitGroupId: 'split-1',
    });
    const solo = makeTx({ accountId: acc.id, amountCents: 1_000 });
    for (const t of [partA, partB, solo]) {
      await db.upsertTransaction(uid, t, false);
    }

    const marked = await db.setTransactionReconciled(uid, partA.id, true);
    expect(marked.map((t) => t.id).sort()).toEqual(
      [partA.id, partB.id].sort()
    );
    expect(marked.every((t) => t.reconciledAt)).toBe(true);

    let data = await db.getUserData(uid);
    expect(
      data.transactions.filter((t) => t.reconciledAt).map((t) => t.id).sort()
    ).toEqual([partA.id, partB.id].sort());

    await db.setTransactionReconciled(uid, partB.id, false);
    data = await db.getUserData(uid);
    expect(data.transactions.every((t) => !t.reconciledAt)).toBe(true);

    const err = await captureError(() =>
      db.setTransactionReconciled(uid, 'tx_x', true)
    );
    expect(httpStatus(err)).toBe(404);
  });

  test('importado nasce conferido e o filtro separa conferidos', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const acc = makeAccount();
    await db.upsertAccount(uid, acc, false);
    const imported = makeTx({
      accountId: acc.id,
      externalId: 'fit-1',
      reconciledAt: '2026-12-14T12:00:00.000Z',
    });
    const manual = makeTx({ accountId: acc.id });
    const { created } = await db.insertTransactionsBulk(uid, [
      imported,
      manual,
    ]);
    expect(created).toHaveLength(2);
    expect(
      mustOne(created.find((t) => t.id === imported.id)).reconciledAt
    ).toBe('2026-12-14T12:00:00.000Z');

    const data = await db.getUserData(uid);
    const base = {
      ...DEFAULT_TRANSACTION_FILTERS,
      period: 'all' as const,
      mode: 'all' as const,
    };
    const context = {
      selectedMonth: '2026-12',
      todayISO: TODAY,
      categoryFilter: 'all',
    };
    const yes = applyTransactionFilters(
      data.transactions,
      { ...base, reconciled: 'yes' },
      context
    );
    expect(yes.map((t) => t.id)).toEqual([imported.id]);
    const no = applyTransactionFilters(
      data.transactions,
      { ...base, reconciled: 'no' },
      context
    );
    expect(no.map((t) => t.id)).toEqual([manual.id]);

    // Persistido antigo/lixo cai para 'all'.
    expect(
      parsePersistedTransactionFilters('{"reconciled":"talvez"}').reconciled
    ).toBe('all');
    expect(
      parsePersistedTransactionFilters('{"reconciled":"yes"}').reconciled
    ).toBe('yes');
  });

  test('saldo conferido = inicial + pagos conferidos (transferência nos dois lados)', () => {
    const acc = account({ initialBalanceCents: 100_000 });
    const other = account({ id: 'acc-2', initialBalanceCents: 0 });
    const txs = [
      tx({ id: 'a', type: 'income', amountCents: 50_000, reconciledAt: 'x' }),
      tx({ id: 'b', amountCents: 20_000, reconciledAt: 'x' }),
      tx({ id: 'c', amountCents: 7_000 }), // não conferido: fora
      tx({
        id: 'd',
        amountCents: 3_000,
        status: 'pending',
        reconciledAt: 'x',
      }), // pendente: fora
      tx({
        id: 'e',
        type: 'transfer',
        amountCents: 10_000,
        targetAccountId: 'acc-2',
        reconciledAt: 'x',
      }),
    ];
    expect(getReconciledBalanceCents(acc, txs)).toBe(120_000);
    expect(getReconciledBalanceCents(other, txs)).toBe(10_000);
  });
});

describe('cascata: purge e geração pausada', () => {
  test('purge após 30 dias apaga conta/lançamentos e desvincula assinatura', async () => {
    const { db, filePath, cleanup } = createFileTestDb();
    try {
      const uid = await seedUser(db);
      const acc = makeAccount();
      await db.upsertAccount(uid, acc, false);
      const linked = makeTx({ accountId: acc.id });
      await db.upsertTransaction(uid, linked, false);
      const subscription = makeSubscription({
        accountId: acc.id,
        nextBillingDate: '2099-01-01',
      });
      await db.upsertSubscription(uid, subscription, false);

      await db.deleteAccount(uid, acc.id);
      // Envelhece a cascata inteira além da retenção.
      const raw = db.getLocalData(uid);
      const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
      for (const a of raw.accounts) a.deletedAt = old;
      for (const t of raw.transactions) t.deletedAt = old;
      db.saveLocal();

      const reopened = reopenFileTestDb(filePath);
      const data = await reopened.getUserData(uid);
      expect(data.accounts).toHaveLength(0);
      expect(data.transactions).toHaveLength(0);
      const rawAfter = reopened.getLocalData(uid);
      expect(rawAfter.accounts).toHaveLength(0);
      expect(rawAfter.transactions).toHaveLength(0);
      const subAfter = mustOne(rawAfter.subscriptions[0]);
      expect(subAfter.accountId).toBeUndefined();

      const err = await captureError(() =>
        reopened.restoreAccount(uid, acc.id)
      );
      expect(httpStatus(err)).toBe(404);
    } finally {
      cleanup();
    }
  });

  test('assinatura vinculada a conta excluída pausa; restaurar gera', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const acc = makeAccount();
    await db.upsertAccount(uid, acc, false);
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const subscription = makeSubscription({
      accountId: acc.id,
      nextBillingDate: yesterday,
    });
    await db.upsertSubscription(uid, subscription, false);

    await db.deleteAccount(uid, acc.id);
    let data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(0);
    expect(mustOne(data.subscriptions[0]).nextBillingDate).toBe(yesterday);

    await db.restoreAccount(uid, acc.id);
    data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(1);
    expect(mustOne(data.transactions[0]).status).toBe('pending');
    expect(mustOne(data.subscriptions[0]).nextBillingDate > yesterday).toBe(
      true
    );
  });
});

describe('[estático] migração 015', () => {
  test('colunas aditivas e idempotentes; schema.ts espelha', () => {
    const root = process.cwd();
    const migration = fs.readFileSync(
      path.join(
        root,
        'supabase/migrations/015_lumen_soft_delete_accounts_cards_reconciled.sql'
      ),
      'utf8'
    );
    expect(migration).toContain('ALTER TABLE public.lumen_accounts');
    expect(migration).toContain('ALTER TABLE public.lumen_credit_cards');
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS deleted_at');
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS reconciled_at');
    expect(migration).toContain(
      'ADD COLUMN IF NOT EXISTS is_balance_adjustment'
    );
    expect(migration).not.toMatch(/DROP TABLE|DROP COLUMN|DELETE FROM/);

    const schema = fs.readFileSync(path.join(root, 'server/schema.ts'), 'utf8');
    expect(schema).toContain('deleted_at');
    expect(schema).toContain('reconciled_at');
    expect(schema).toContain('is_balance_adjustment');
  });
});
