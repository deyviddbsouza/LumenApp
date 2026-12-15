import { describe, expect, test } from 'bun:test';
import {
  applyGoalContribution,
  budgetPace,
  goalProjection,
  sortBudgetsByRisk,
  suggestedContributions,
  unbudgetedSpending,
} from '../src/utils/planningInsights';
import type { Budget, Goal, Transaction } from '../src/types/lumen';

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

const goal = (partial: Partial<Goal>): Goal => ({
  id: 'g1',
  title: 'Viagem',
  targetCents: 1_000_000,
  currentCents: 200_000,
  monthlyTargetCents: 50_000,
  targetDate: '2027-12-15',
  ...partial,
});

describe('budgetPace', () => {
  test('marcador esperado = dia/dias do mês, só no mês corrente', () => {
    const pace = budgetPace(45_000, 100_000, '2026-12', '2026-12-14');
    expect(pace.expectedPct).toBe(45); // 14/31
    expect(pace.paceLabel).toBe('dentro do ritmo do mês');
    const past = budgetPace(45_000, 100_000, '2026-11', '2026-12-14');
    expect(past.expectedPct).toBeNull();
    expect(past.paceLabel).toBeNull();
    const future = budgetPace(0, 100_000, '2027-01', '2026-12-14');
    expect(future.expectedPct).toBeNull();
  });

  test('70% no dia 10 projeta passar em ~5 dias', () => {
    const pace = budgetPace(70_000, 100_000, '2026-12', '2026-12-10');
    expect(pace.daysToExceed).toBe(5); // faltam 300, média 70/dia
    expect(pace.paceLabel).toContain('vai passar em ~5 dias');
    expect(pace.status).toBe('ok');
  });

  test('perto do limite e estourado', () => {
    expect(budgetPace(85_000, 100_000, '2026-12', '2026-12-28').status).toBe('near');
    const over = budgetPace(120_000, 100_000, '2026-12', '2026-12-14');
    expect(over.status).toBe('over');
    expect(over.paceLabel).toBeNull();
  });

  test('sem gasto fica dentro do ritmo', () => {
    const pace = budgetPace(0, 100_000, '2026-12', '2026-12-14');
    expect(pace.paceLabel).toBe('dentro do ritmo do mês');
    expect(pace.daysToExceed).toBeNull();
  });
});

describe('sortBudgetsByRisk', () => {
  test('estourados primeiro, depois maior %, desempate estável', () => {
    const mk = (category: string, pct: number, isOver = false) => ({
      budget: { id: category, category, limitCents: 100 } as Budget,
      spentCents: pct,
      pct,
      isOver,
    });
    const sorted = sortBudgetsByRisk([
      mk('A', 50),
      mk('B', 90),
      mk('C', 130, true),
      mk('D', 90),
      mk('E', 110, true),
    ]);
    expect(sorted.map((s) => s.budget.category)).toEqual(['C', 'E', 'B', 'D', 'A']);
  });
});

describe('unbudgetedSpending', () => {
  test('soma despesas sem teto, ignora receita/transferência/outro mês', () => {
    const budgets: Budget[] = [{ id: 'b1', category: 'Alimentação', limitCents: 100_000 }];
    const result = unbudgetedSpending(
      [
        tx({ category: 'Alimentação', amountCents: 50_000 }),
        tx({ category: 'Lazer', amountCents: 84_000 }),
        tx({ category: 'Transporte', amountCents: 10_000, cardId: 'c1' }),
        tx({ category: 'Lazer', amountCents: 5_000, type: 'income' }),
        tx({ category: 'Lazer', amountCents: 7_000, date: '2026-11-10' }),
        tx({ category: 'Lazer', amountCents: 9_000, type: 'transfer' }),
      ],
      budgets,
      '2026-12'
    );
    expect(result.totalCents).toBe(94_000);
    expect(result.byCategory[0]).toEqual({ category: 'Lazer', totalCents: 84_000 });
  });

  test('zero quando tudo tem orçamento', () => {
    const budgets: Budget[] = [{ id: 'b1', category: 'Lazer', limitCents: 1 }];
    expect(unbudgetedSpending([tx({ category: 'Lazer' })], budgets, '2026-12').totalCents).toBe(0);
  });
});

describe('suggestedContributions', () => {
  test('frações da meta mensal', () => {
    expect(suggestedContributions(goal({ monthlyTargetCents: 40_000 }))).toEqual([
      10_000, 20_000, 40_000,
    ]);
  });

  test('sem meta mensal usa frações do que falta (meta grande)', () => {
    // faltam R$ 50.000 → 500 / 1.250 / 2.500
    const values = suggestedContributions(
      goal({ targetCents: 5_000_000, currentCents: 0, monthlyTargetCents: 0 })
    );
    expect(values).toEqual([50_000, 125_000, 250_000]);
  });

  test('limitado ao que falta e vazio se atingida', () => {
    expect(
      suggestedContributions(goal({ currentCents: 990_000, monthlyTargetCents: 50_000 }))
    ).toEqual([10_000]);
    expect(suggestedContributions(goal({ currentCents: 1_000_000 }))).toEqual([]);
  });
});

describe('goalProjection', () => {
  test('atrasada: previsão depois do alvo + necessário', () => {
    // faltam R$ 8.000, ritmo R$ 500/mês → 16 meses (abr/2028);
    // alvo dez/2027 (12 meses) → 4 meses depois; necessário ~R$ 666,67
    const p = goalProjection(goal({}), '2026-12-15');
    expect(p.status).toBe('late');
    expect(p.monthsToReach).toBe(16);
    expect(p.reachLabel).toBe('abril de 2028');
    expect(p.monthsVsTarget).toBe(4);
    expect(p.requiredMonthlyCents).toBe(Math.ceil(800_000 / 12));
    expect(p.label).toContain('4 meses depois do alvo');
  });

  test('no prazo/adiantada', () => {
    const p = goalProjection(goal({ monthlyTargetCents: 100_000 }), '2026-12-15');
    expect(p.status).toBe('onTrack');
    expect(p.monthsToReach).toBe(8);
  });

  test('vencida e atingida', () => {
    const overdue = goalProjection(goal({ targetDate: '2026-11-01' }), '2026-12-15');
    expect(overdue.status).toBe('overdue');
    expect(overdue.requiredMonthlyCents).toBe(800_000);
    const done = goalProjection(goal({ currentCents: 1_000_000 }), '2026-12-15');
    expect(done.status).toBe('achieved');
    expect(done.requiredMonthlyCents).toBeNull();
  });

  test('sem meta mensal não inventa previsão, só o necessário', () => {
    const p = goalProjection(goal({ monthlyTargetCents: 0 }), '2026-12-15');
    expect(p.status).toBe('noPace');
    expect(p.reachLabel).toBeNull();
    expect(p.requiredMonthlyCents).toBe(Math.ceil(800_000 / 12));
  });
});

describe('applyGoalContribution (desfazer do aporte)', () => {
  test('regressão: faltam R$ 100, aporte de R$ 500 aplica 100 e desfazer volta ao valor anterior', () => {
    const before = goal({ targetCents: 100_000, currentCents: 90_000 });
    const applied = applyGoalContribution(before, 50_000);
    expect(applied.nextCurrentCents).toBe(100_000);
    expect(applied.appliedCents).toBe(10_000);

    // Desfazer reverte o delta aplicado, não os R$ 500 digitados:
    // antes do fix a meta caía para R$ 500 (R$ 400 abaixo do original).
    const undone = applyGoalContribution(
      { ...before, currentCents: applied.nextCurrentCents },
      -applied.appliedCents
    );
    expect(undone.nextCurrentCents).toBe(before.currentCents);
    expect(undone.appliedCents).toBe(-10_000);
  });

  test('aporte dentro do restante aplica inteiro e desfaz inteiro', () => {
    const before = goal({ targetCents: 100_000, currentCents: 90_000 });
    const applied = applyGoalContribution(before, 5_000);
    expect(applied).toEqual({ nextCurrentCents: 95_000, appliedCents: 5_000 });
    const undone = applyGoalContribution(
      { ...before, currentCents: applied.nextCurrentCents },
      -applied.appliedCents
    );
    expect(undone.nextCurrentCents).toBe(90_000);
  });

  test('meta atingida não aplica nada; reversão nunca deixa negativo', () => {
    const done = goal({ targetCents: 100_000, currentCents: 100_000 });
    expect(applyGoalContribution(done, 50_000)).toEqual({
      nextCurrentCents: 100_000,
      appliedCents: 0,
    });
    const low = goal({ targetCents: 100_000, currentCents: 3_000 });
    expect(applyGoalContribution(low, -50_000)).toEqual({
      nextCurrentCents: 0,
      appliedCents: -3_000,
    });
  });

  test('meta acima do alvo não é reduzida por aporte positivo', () => {
    const over = goal({ targetCents: 100_000, currentCents: 110_000 });
    expect(applyGoalContribution(over, 10_000)).toEqual({
      nextCurrentCents: 110_000,
      appliedCents: 0,
    });
  });
});
