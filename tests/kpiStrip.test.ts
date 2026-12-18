/**
 * Faixa de indicadores da Principal: os 4 cálculos sobre as fontes
 * já existentes (budgetsForMonth, cardInvoices, metas, reminders).
 */
import { describe, expect, test } from 'bun:test';
import {
  budgetKpi,
  goalsKpi,
  openInvoicesKpi,
  projectedBalanceKpi,
} from '../src/components/views/overview/KpiStrip';
import type { EffectiveBudget } from '../src/utils/planningInsights';
import type { CardInvoiceSummary } from '../src/utils/cardInvoiceCycle';
import type { Goal } from '../src/types/lumen';
import type { Reminder } from '../src/utils/reminders';

const effective = (
  overrides: Partial<EffectiveBudget> & {
    category?: string;
    kind?: 'category' | 'total';
  }
): EffectiveBudget => {
  const { category = 'Alimentação', kind, ...rest } = overrides;
  return {
    budget: { id: `bud-${category}`, category, limitCents: 100_000, kind },
    isExactMonth: true,
    baseLimitCents: 100_000,
    rolloverCents: 0,
    effectiveLimitCents: 100_000,
    spentCents: 0,
    ...rest,
  };
};

describe('KPI orçamento do mês', () => {
  test('sem teto geral: soma categorias (limite efetivo com rollover)', () => {
    const kpi = budgetKpi([
      effective({ category: 'Alimentação', spentCents: 60_000 }),
      effective({
        category: 'Lazer',
        effectiveLimitCents: 50_000,
        spentCents: 15_000,
      }),
    ]);
    expect(kpi.hasBudget).toBe(true);
    expect(kpi.fromTotal).toBe(false);
    expect(kpi.spentCents).toBe(75_000);
    expect(kpi.limitCents).toBe(150_000);
    expect(kpi.pct).toBe(50);
    expect(kpi.isOver).toBe(false);
  });

  test('com teto geral: usa só o teto, sem contar o gasto duas vezes', () => {
    const kpi = budgetKpi([
      effective({
        category: '__total__',
        kind: 'total',
        effectiveLimitCents: 200_000,
        spentCents: 150_000,
      }),
      // Categoria dentro do teto: se somasse, daria 210 mil de gasto.
      effective({ category: 'Alimentação', spentCents: 60_000 }),
    ]);
    expect(kpi.fromTotal).toBe(true);
    expect(kpi.spentCents).toBe(150_000);
    expect(kpi.limitCents).toBe(200_000);
    expect(kpi.pct).toBe(75);
  });

  test('estouro passa de 100% e marca isOver', () => {
    const kpi = budgetKpi([effective({ spentCents: 120_000 })]);
    expect(kpi.pct).toBe(120);
    expect(kpi.isOver).toBe(true);
  });

  test('sem orçamento: estado vazio honesto, sem número inventado', () => {
    const kpi = budgetKpi([]);
    expect(kpi.hasBudget).toBe(false);
    expect(kpi.pct).toBe(0);
  });
});

const summary = (openCents: number): CardInvoiceSummary =>
  ({ openCents }) as CardInvoiceSummary;

describe('KPI fatura em aberto', () => {
  test('soma o openCents de todos os cartões do mapa existente', () => {
    const kpi = openInvoicesKpi(
      new Map([
        ['card-1', summary(49_160)],
        ['card-2', summary(10_000)],
        ['card-3', summary(0)],
      ])
    );
    expect(kpi).toEqual({ cardsCount: 3, openCents: 59_160 });
  });

  test('sem cartão: zero cartões, zero fatura', () => {
    expect(openInvoicesKpi(new Map())).toEqual({
      cardsCount: 0,
      openCents: 0,
    });
  });
});

const goal = (overrides: Partial<Goal> & Pick<Goal, 'id'>): Goal => ({
  title: 'Meta',
  targetCents: 100_000,
  currentCents: 0,
  monthlyTargetCents: 10_000,
  targetDate: '2027-12-31',
  ...overrides,
});

describe('KPI metas', () => {
  test('% agregado sobre o alvo total, com atrasadas contadas', () => {
    const kpi = goalsKpi(
      [
        goal({ id: 'g1', currentCents: 50_000 }),
        // Vencida: data-alvo passada e ainda falta.
        goal({ id: 'g2', currentCents: 10_000, targetDate: '2026-01-31' }),
      ],
      [],
      new Map(),
      '2026-12-18'
    );
    expect(kpi.goalsCount).toBe(2);
    expect(kpi.currentCents).toBe(60_000);
    expect(kpi.targetCents).toBe(200_000);
    expect(kpi.pct).toBe(30);
    expect(kpi.lateCount).toBe(1);
  });

  test('meta acima do alvo entra com no máximo 100% dela', () => {
    const kpi = goalsKpi(
      [goal({ id: 'g1', currentCents: 150_000 })],
      [],
      new Map(),
      '2026-12-18'
    );
    expect(kpi.pct).toBe(100);
    expect(kpi.lateCount).toBe(0);
  });

  test('progresso efetivo inclui variação da conta vinculada', () => {
    const kpi = goalsKpi(
      [
        goal({
          id: 'g1',
          currentCents: 0,
          linkedAccountId: 'acc-1',
          linkedBaselineCents: 20_000,
        }),
      ],
      [],
      new Map([['acc-1', 70_000]]),
      '2026-12-18'
    );
    // Saldo subiu 50 mil desde o vínculo = 50% da meta.
    expect(kpi.currentCents).toBe(50_000);
    expect(kpi.pct).toBe(50);
  });

  test('sem metas: estado vazio honesto', () => {
    const kpi = goalsKpi([], [], new Map(), '2026-12-18');
    expect(kpi).toEqual({
      goalsCount: 0,
      pct: 0,
      currentCents: 0,
      targetCents: 0,
      lateCount: 0,
    });
  });
});

describe('KPI saldo projetado', () => {
  const negative: Reminder = {
    id: 'negative-projected-balance',
    kind: 'negative-projected-balance',
    severity: 'danger',
    target: 'overview',
    amountCents: -32_050,
    projectedDate: '2027-01-05',
  };

  test('reaproveita o reminder existente, sem recalcular projeção', () => {
    expect(projectedBalanceKpi([negative])).toBe(negative);
  });

  test('sem o reminder: undefined (tile mostra "Em dia")', () => {
    expect(projectedBalanceKpi([])).toBeUndefined();
    expect(
      projectedBalanceKpi([
        { ...negative, id: 'x', kind: 'overdue-pending' },
      ])
    ).toBeUndefined();
  });
});
