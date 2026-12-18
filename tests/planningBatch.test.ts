import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  budgetsForMonth,
  copyBudgetsFromPreviousMonth,
  goalContributionPaceCents,
  goalEffectiveCurrentCents,
  goalProjection,
  TOTAL_BUDGET_CATEGORY,
} from '../src/utils/planningInsights';
import { buildReminders, DEFAULT_REMINDER_PREFS } from '../src/utils/reminders';
import { getAccountBalanceCents } from '../src/data/lumenRepository';
import type { Budget, Goal, Transaction } from '../src/types/lumen';
import {
  createTestDb,
  makeAccount,
  must,
  seedUser,
} from './priority/helpers.ts';

const tx = (partial: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(36),
  title: 'x',
  amountCents: 1000,
  type: 'expense',
  category: 'Alimentação',
  accountId: 'a1',
  date: '2026-12-10',
  status: 'paid',
  ...partial,
});

const goal = (partial: Partial<Goal> = {}): Goal => ({
  id: 'g1',
  title: 'Viagem',
  targetCents: 1_000_000,
  currentCents: 0,
  monthlyTargetCents: 0,
  targetDate: '2027-12-15',
  ...partial,
});

describe('orçamento por vigência', () => {
  const budgets: Budget[] = [
    { id: 'b1', category: 'Alimentação', limitCents: 80_000, month: '2026-10' },
    { id: 'b2', category: 'Alimentação', limitCents: 100_000, month: '2026-12' },
  ];

  test('mês passado mantém o limite que valia nele', () => {
    expect(budgetsForMonth(budgets, '2026-09')).toEqual([]);
    expect(budgetsForMonth(budgets, '2026-11')[0]?.effectiveLimitCents).toBe(80_000);
    expect(budgetsForMonth(budgets, '2026-12')[0]?.effectiveLimitCents).toBe(100_000);
    expect(budgetsForMonth(budgets, '2027-03')[0]?.effectiveLimitCents).toBe(100_000);
    expect(budgetsForMonth(budgets, '2026-11')[0]?.isExactMonth).toBe(false);
  });

  test('legado sem month vale desde sempre', () => {
    const legacy: Budget[] = [{ id: 'b', category: 'Lazer', limitCents: 50_000 }];
    expect(budgetsForMonth(legacy, '2020-01')[0]?.effectiveLimitCents).toBe(50_000);
  });

  test('copiar do mês anterior só cria o que falta', () => {
    const inputs = copyBudgetsFromPreviousMonth(budgets, '2027-01');
    expect(inputs).toEqual([
      {
        category: 'Alimentação',
        limitCents: 100_000,
        month: '2027-01',
        rollover: undefined,
        kind: undefined,
      },
    ]);
    const withExact = [
      ...budgets,
      { id: 'b3', category: 'Alimentação', limitCents: 90_000, month: '2027-01' },
    ];
    expect(copyBudgetsFromPreviousMonth(withExact, '2027-01')).toEqual([]);
  });

  test('rollover soma a sobra do mês anterior, só quando ligado', () => {
    const withRollover: Budget[] = [
      {
        id: 'b1',
        category: 'Alimentação',
        limitCents: 100_000,
        month: '2026-11',
        rollover: true,
      },
    ];
    const transactions = [
      tx({ amountCents: 70_000, date: '2026-11-10' }),
      tx({ amountCents: 10_000, date: '2026-12-05' }),
    ];
    const dec = budgetsForMonth(withRollover, '2026-12', transactions)[0];
    expect(dec?.rolloverCents).toBe(30_000);
    expect(dec?.effectiveLimitCents).toBe(130_000);

    const without = budgetsForMonth(
      [{ ...withRollover[0]!, rollover: false }],
      '2026-12',
      transactions
    )[0];
    expect(without?.effectiveLimitCents).toBe(100_000);

    // Estouro não vira rollover negativo.
    const over = budgetsForMonth(withRollover, '2026-12', [
      tx({ amountCents: 150_000, date: '2026-11-10' }),
    ])[0];
    expect(over?.rolloverCents).toBe(0);
  });

  test('teto geral soma todas as despesas, independente das categorias', () => {
    const all: Budget[] = [
      { id: 't', category: TOTAL_BUDGET_CATEGORY, limitCents: 300_000, month: '2026-12', kind: 'total' },
      { id: 'c', category: 'Alimentação', limitCents: 100_000, month: '2026-12' },
    ];
    const transactions = [
      tx({ amountCents: 40_000 }),
      tx({ amountCents: 25_000, category: 'Moradia' }),
      tx({ amountCents: 999_000, type: 'income', category: 'Salário' }),
    ];
    const effective = budgetsForMonth(all, '2026-12', transactions);
    expect(effective.find((e) => e.budget.kind === 'total')?.spentCents).toBe(65_000);
    expect(effective.find((e) => e.budget.kind !== 'total')?.spentCents).toBe(40_000);
  });
});

describe('meta: vínculo, ritmo e projeção', () => {
  test('progresso efetivo = só-registro + variação da conta vinculada', () => {
    const g = goal({
      currentCents: 10_000,
      linkedAccountId: 'acc-poup',
      linkedBaselineCents: 500_000,
    });
    expect(goalEffectiveCurrentCents(g, 500_000)).toBe(10_000);
    expect(goalEffectiveCurrentCents(g, 560_000)).toBe(70_000); // aporte+rendimento
    expect(goalEffectiveCurrentCents(g, 450_000)).toBe(0); // nunca negativo
    expect(goalEffectiveCurrentCents(goal({ currentCents: 5_000 }), null)).toBe(5_000);
  });

  test('ritmo real dos últimos 90 dias; sem histórico, null', () => {
    const contributions = [
      { id: '1', goalId: 'g1', amountCents: 30_000, date: '2026-11-17', recordOnly: true },
      { id: '2', goalId: 'g1', amountCents: 30_000, date: '2026-12-17', recordOnly: true },
      { id: '3', goalId: 'g1', amountCents: 99_000, date: '2026-12-01', recordOnly: true, reversedAt: '2026-12-02T00:00:00Z' },
    ];
    expect(goalContributionPaceCents(contributions, '2026-12-17')).toBe(60_000);
    expect(goalContributionPaceCents(contributions.slice(0, 1), '2026-12-17')).toBeNull();
    expect(goalContributionPaceCents([], '2026-12-17')).toBeNull();
    expect(goalContributionPaceCents(undefined, '2026-12-17')).toBeNull();
  });

  test('projeção prefere ritmo real e declara a fonte', () => {
    const g = goal({ monthlyTargetCents: 10_000 });
    const contributions = [
      { id: '1', goalId: 'g1', amountCents: 100_000, date: '2026-11-17', recordOnly: true },
      { id: '2', goalId: 'g1', amountCents: 100_000, date: '2026-12-17', recordOnly: true },
    ];
    const withHistory = goalProjection(g, '2026-12-17', { contributions });
    expect(withHistory.paceSource).toBe('history');
    expect(withHistory.monthsToReach).toBe(5); // 1.000.000 / 200.000 por mês
    const without = goalProjection(g, '2026-12-17');
    expect(without.paceSource).toBe('monthly-target');
    expect(without.monthsToReach).toBe(100);
  });
});

describe('lembrete de meta em atraso', () => {
  test('meta vencida não atingida avisa; atingida e futura não', () => {
    const reminders = buildReminders({
      cards: [],
      transactions: [],
      budgets: [],
      goals: [
        goal({ id: 'vencida', title: 'Reserva', targetDate: '2026-12-01', currentCents: 100_000 }),
        goal({ id: 'atingida', targetDate: '2026-12-01', currentCents: 1_000_000 }),
        goal({ id: 'futura', targetDate: '2027-06-01' }),
      ],
      prefs: DEFAULT_REMINDER_PREFS,
      today: '2026-12-17',
    });
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.kind).toBe('goal-overdue');
    expect(reminders[0]?.goalId).toBe('vencida');
    expect(reminders[0]?.amountCents).toBe(900_000);
    expect(reminders[0]?.daysOverdue).toBe(16);
    expect(reminders[0]?.target).toBe('budgets');

    const off = buildReminders({
      cards: [],
      transactions: [],
      budgets: [],
      goals: [goal({ targetDate: '2026-12-01' })],
      prefs: { ...DEFAULT_REMINDER_PREFS, 'goal-overdue': false },
      today: '2026-12-17',
    });
    expect(off).toEqual([]);
  });

  test('aviso de orçamento usa o limite vigente com rollover', () => {
    const reminders = buildReminders({
      cards: [],
      budgets: [
        {
          id: 'b1',
          category: 'Alimentação',
          limitCents: 100_000,
          month: '2026-11',
          rollover: true,
        },
      ],
      transactions: [
        tx({ amountCents: 50_000, date: '2026-11-10' }),
        // 90% do limite base, mas 60% do efetivo (100 + 50 de sobra)
        tx({ amountCents: 90_000, date: '2026-12-10' }),
      ],
      prefs: DEFAULT_REMINDER_PREFS,
      today: '2026-12-17',
    });
    expect(reminders.filter((r) => r.kind === 'budget-limit')).toEqual([]);
  });
});

describe('servidor local: duplicado, aporte e undo', () => {
  test('dois orçamentos da mesma categoria no mês: 409; mês diferente ok', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    await db.upsertBudget(
      user,
      { id: 'bud-1', category: 'Alimentação', limitCents: 80_000, month: '2026-12' },
      false
    );
    await expect(
      db.upsertBudget(
        user,
        { id: 'bud-2', category: 'Alimentação', limitCents: 90_000, month: '2026-12' },
        false
      )
    ).rejects.toMatchObject({ statusCode: 409 });
    const jan = await db.upsertBudget(
      user,
      { id: 'bud-3', category: 'Alimentação', limitCents: 90_000, month: '2027-01' },
      false
    );
    expect(jan.month).toBe('2027-01');
    // Editar a linha de dezembro para janeiro não move a vigência:
    // cria linha nova e dezembro continua existindo.
    const moved = await db.upsertBudget(
      user,
      { id: 'bud-1', category: 'Lazer', limitCents: 10_000, month: '2027-02' },
      true
    );
    expect(moved.id).not.toBe('bud-1');
    const data = await db.getUserData(user);
    expect(data.budgets.find((b) => b.id === 'bud-1')?.month).toBe('2026-12');
  });

  test('aporte debitando conta cria despesa, histórico e undo reverte os dois', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 200_000 });
    await db.upsertAccount(user, account, false);
    await db.upsertGoal(user, goal({ id: 'goal-1' }), false);

    const result = await db.contributeGoal(user, 'goal-1', 50_000, {
      accountId: account.id,
      date: '2026-12-17',
    });
    expect(result.appliedCents).toBe(50_000);
    expect(result.recordOnly).toBe(false);
    let data = await db.getUserData(user);
    expect(data.goals[0]?.currentCents).toBe(50_000);
    expect(getAccountBalanceCents(account, data.transactions)).toBe(150_000);
    expect(data.goalContributions).toHaveLength(1);
    expect(data.goalContributions[0]?.transactionId).toBe(result.transactionId);

    const undone = await db.undoGoalContribution(
      user,
      'goal-1',
      must(result.contributionId)
    );
    expect(undone.appliedCents).toBe(-50_000);
    data = await db.getUserData(user);
    expect(data.goals[0]?.currentCents).toBe(0);
    expect(getAccountBalanceCents(account, data.transactions)).toBe(200_000);
    expect(data.goalContributions[0]?.reversedAt).toBeTruthy();
    // Undo de novo é idempotente.
    const again = await db.undoGoalContribution(
      user,
      'goal-1',
      must(result.contributionId)
    );
    expect(again.appliedCents).toBe(0);
  });

  test('aporte só registro não movimenta conta e fica rotulado', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 200_000 });
    await db.upsertAccount(user, account, false);
    await db.upsertGoal(user, goal({ id: 'goal-1' }), false);
    const result = await db.contributeGoal(user, 'goal-1', 30_000, {
      date: '2026-12-17',
    });
    expect(result.recordOnly).toBe(true);
    const data = await db.getUserData(user);
    expect(data.transactions).toEqual([]);
    expect(data.goalContributions[0]?.recordOnly).toBe(true);
    expect(getAccountBalanceCents(account, data.transactions)).toBe(200_000);
  });

  test('meta vinculada: aporte transfere e não conta duas vezes', async () => {
    const db = createTestDb();
    const user = await seedUser(db);
    const checking = makeAccount({ initialBalanceCents: 200_000 });
    const savings = makeAccount({
      name: 'Poupança',
      kind: 'savings',
      initialBalanceCents: 500_000,
    });
    await db.upsertAccount(user, checking, false);
    await db.upsertAccount(user, savings, false);
    await db.upsertGoal(
      user,
      goal({
        id: 'goal-1',
        linkedAccountId: savings.id,
        linkedBaselineCents: 500_000,
      }),
      false
    );

    const result = await db.contributeGoal(user, 'goal-1', 50_000, {
      accountId: checking.id,
      date: '2026-12-17',
    });
    let data = await db.getUserData(user);
    const savedGoal = must(data.goals[0]);
    // currentCents não sobe: o progresso vem do saldo da poupança.
    expect(savedGoal.currentCents).toBe(0);
    expect(
      goalEffectiveCurrentCents(
        savedGoal,
        getAccountBalanceCents(savings, data.transactions)
      )
    ).toBe(50_000);
    expect(getAccountBalanceCents(checking, data.transactions)).toBe(150_000);

    // Debitar a própria vinculada é recusado.
    await expect(
      db.contributeGoal(user, 'goal-1', 10_000, {
        accountId: savings.id,
        date: '2026-12-17',
      })
    ).rejects.toMatchObject({ statusCode: 400 });

    await db.undoGoalContribution(user, 'goal-1', must(result.contributionId));
    data = await db.getUserData(user);
    expect(getAccountBalanceCents(checking, data.transactions)).toBe(200_000);
    expect(
      goalEffectiveCurrentCents(
        must(data.goals[0]),
        getAccountBalanceCents(savings, data.transactions)
      )
    ).toBe(0);
  });

  test('migração 014 aplicada com unique, backup e ordem documentada', () => {
    const sql = readFileSync(
      'supabase/migrations/014_lumen_planning_budgets_goals.sql',
      'utf8'
    );
    expect(sql).toContain('idx_lumen_budgets_user_category_month');
    expect(sql).toContain('lumen_budgets_duplicates_backup');
    expect(sql).toContain('lumen_goal_contributions');
    expect(sql).toContain('Aplicada em produção');
    expect(sql).toContain('ANTES do');
  });
});
