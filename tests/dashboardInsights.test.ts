import { describe, expect, test } from 'bun:test';
import {
  buildDashboardInsights,
  buildMonthlyEvolution,
  cardLimitUsagePct,
  compareMonthTotals,
  computeAccountBalancesCents,
  monthComparisonLabel,
  monthNamePt,
  monthResultComposition,
  monthResultVariation,
  pendingAccountTotalsCents,
  previousMonthKey,
} from '../src/utils/dashboardInsights';
import { getAccountBalanceCents } from '../src/data/lumenRepository';
import type { Account, Transaction } from '../src/types/lumen';

describe('comparação com o mês anterior', () => {
  test('despesas maiores/menores/iguais', () => {
    expect(monthComparisonLabel('despesas', 11200, 10000, '2026-11')).toBe(
      'despesas 12% maiores que em novembro'
    );
    expect(monthComparisonLabel('despesas', 8000, 10000, '2026-11')).toBe(
      'despesas 20% menores que em novembro'
    );
    expect(monthComparisonLabel('receitas', 10000, 10000, '2026-11')).toBe(
      'receitas iguais às de novembro'
    );
  });

  test('mês anterior zerado não inventa percentual', () => {
    expect(compareMonthTotals(5000, 0)).toEqual({ pct: null, direction: 'none' });
    expect(monthComparisonLabel('despesas', 5000, 0, '2026-11')).toBeNull();
    expect(compareMonthTotals(0, 0)).toEqual({ pct: 0, direction: 'same' });
    expect(compareMonthTotals(0, 10000)).toEqual({ pct: -100, direction: 'down' });
  });

  test('virada de ano e nome do mês', () => {
    expect(previousMonthKey('2027-01')).toBe('2026-12');
    expect(monthNamePt('2026-12')).toBe('dezembro');
    expect(monthComparisonLabel('despesas', 11000, 10000, '2026-12')).toBe(
      'despesas 10% maiores que em dezembro'
    );
  });
});

describe('variação do resultado do mês (fluxo, não saldo)', () => {
  test('base positiva: delta e percentual', () => {
    expect(monthResultVariation(135000, 100000)).toEqual({
      deltaCents: 35000,
      pct: 35,
    });
    expect(monthResultVariation(80000, 100000)).toEqual({
      deltaCents: -20000,
      pct: -20,
    });
  });

  test('base zerada ou negativa: só delta, sem percentual enganoso', () => {
    expect(monthResultVariation(50000, 0)).toEqual({
      deltaCents: 50000,
      pct: null,
    });
    expect(monthResultVariation(50000, -40000)).toEqual({
      deltaCents: 90000,
      pct: null,
    });
    expect(monthResultVariation(-10000, -40000)).toEqual({
      deltaCents: 30000,
      pct: null,
    });
  });

  test('igual e variação gigante não mostram percentual', () => {
    expect(monthResultVariation(100000, 100000)).toEqual({
      deltaCents: 0,
      pct: null,
    });
    expect(monthResultVariation(1000000, 100)).toEqual({
      deltaCents: 999900,
      pct: null,
    });
  });
});

describe('pendências em conta (contexto do saldo)', () => {
  test('só pendentes fora do cartão, por tipo', () => {
    const tx = (partial: Partial<Transaction>): Transaction =>
      ({
        id: Math.random().toString(),
        type: 'expense',
        amountCents: 0,
        accountId: 'a1',
        status: 'pending',
        date: '2026-12-10',
        ...partial,
      }) as Transaction;
    expect(
      pendingAccountTotalsCents([
        tx({ amountCents: 150000 }),
        tx({ type: 'income', amountCents: 20000 }),
        tx({ amountCents: 7000, cardId: 'c1' }),
        tx({ amountCents: 9000, status: 'paid' }),
        tx({ type: 'transfer', amountCents: 5000 }),
      ])
    ).toEqual({ expenseCents: 150000, incomeCents: 20000 });
  });
});

describe('percentual do limite do cartão', () => {
  test('fatura aberta sobre o limite', () => {
    expect(cardLimitUsagePct(62000, 100000)).toBe(62);
    expect(cardLimitUsagePct(0, 100000)).toBe(0);
    expect(cardLimitUsagePct(150000, 100000)).toBe(150);
    expect(cardLimitUsagePct(1000, 0)).toBe(0);
  });
});

describe('saldos por conta em uma passada', () => {
  const accounts = [
    { id: 'a1', initialBalanceCents: 10000 },
    { id: 'a2', initialBalanceCents: 0 },
  ] as Account[];
  const tx = (partial: Partial<Transaction>): Transaction =>
    ({
      id: Math.random().toString(),
      type: 'expense',
      amountCents: 0,
      accountId: 'a1',
      status: 'paid',
      ...partial,
    }) as Transaction;
  const transactions = [
    tx({ type: 'income', amountCents: 5000 }),
    tx({ type: 'expense', amountCents: 2000 }),
    tx({ type: 'expense', amountCents: 9999, status: 'pending' }),
    tx({ type: 'expense', amountCents: 7000, cardId: 'c1' }),
    tx({ type: 'transfer', amountCents: 3000, targetAccountId: 'a2' }),
  ];

  test('bate com getAccountBalanceCents conta a conta', () => {
    const balances = computeAccountBalancesCents(accounts, transactions);
    for (const acc of accounts) {
      expect(balances.get(acc.id)).toBe(
        getAccountBalanceCents(acc, transactions)
      );
    }
    expect(balances.get('a1')).toBe(10000);
    expect(balances.get('a2')).toBe(3000);
  });
});

describe('evolução mensal de 6 meses (histórico realizado)', () => {
  const tx = (partial: Partial<Transaction>): Transaction =>
    ({
      id: Math.random().toString(),
      type: 'expense',
      amountCents: 0,
      accountId: 'a1',
      status: 'paid',
      date: '2026-12-10',
      ...partial,
    }) as Transaction;

  test('janela termina no mês selecionado, cronológica, com virada de ano', () => {
    const points = buildMonthlyEvolution([], '2027-02');
    expect(points.map((p) => p.monthKey)).toEqual([
      '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02',
    ]);
    expect(points.every((p) => p.netCents === 0)).toBe(true);
  });

  test('soma receitas/despesas por mês; pendente entra, transferência fora', () => {
    const points = buildMonthlyEvolution(
      [
        tx({ type: 'income', amountCents: 650000, date: '2026-12-05' }),
        tx({ type: 'expense', amountCents: 150000, date: '2026-12-08', status: 'pending' }),
        tx({ type: 'expense', amountCents: 50000, date: '2026-11-20' }),
        tx({ type: 'transfer', amountCents: 99900, date: '2026-12-09', targetAccountId: 'a2' }),
        tx({ type: 'income', amountCents: 77700, date: '2026-06-15' }), // fora da janela
      ],
      '2026-12'
    );
    const dez = points[5]!;
    expect(dez.incomeCents).toBe(650000);
    expect(dez.expenseCents).toBe(150000);
    expect(dez.netCents).toBe(500000);
    expect(points[4]!.expenseCents).toBe(50000);
    expect(points[4]!.netCents).toBe(-50000);
  });
});


describe('insights acionáveis do dashboard', () => {
  const tx = (partial: Partial<Transaction>): Transaction =>
    ({
      id: Math.random().toString(36).slice(2),
      title: 'x',
      amountCents: 0,
      type: 'expense',
      category: 'Alimentação',
      accountId: 'a1',
      date: '2026-12-10',
      status: 'paid',
      ...partial,
    }) as Transaction;
  const base = {
    budgets: [],
    selectedMonth: '2026-12',
    today: '2026-12-17',
    totalBalanceCents: 0,
  };

  test('categoria variou vs mês anterior no mesmo período, com % de base sã', () => {
    const insights = buildDashboardInsights({
      ...base,
      totalBalanceCents: 500_000,
      transactions: [
        tx({ amountCents: 132_000, date: '2026-12-10' }),
        tx({ amountCents: 100_000, date: '2026-11-10' }),
        // Depois do dia 17 em novembro não entra: mesmo período.
        tx({ amountCents: 90_000, date: '2026-11-25' }),
        tx({ type: 'income', category: 'Salário', amountCents: 500_000, date: '2026-12-05' }),
      ],
    });
    const category = insights.find((i) => i.id === 'category-variation');
    expect(category?.text).toContain('Alimentação');
    expect(category?.text).toContain('a mais que em novembro até o dia 17');
    expect(category?.text).toContain('+32%');
  });

  test('base insana não vira percentual: mês anterior pequeno fica fora', () => {
    const insights = buildDashboardInsights({
      ...base,
      totalBalanceCents: 500_000,
      transactions: [
        tx({ amountCents: 50_000, date: '2026-12-10' }),
        tx({ amountCents: 2_000, date: '2026-11-10' }),
        tx({ type: 'income', category: 'Salário', amountCents: 500_000, date: '2026-12-05' }),
      ],
    });
    expect(insights.some((i) => i.id === 'category-variation')).toBe(false);
  });

  test('pendências sem cobertura viram alerta com o que falta', () => {
    const insights = buildDashboardInsights({
      ...base,
      totalBalanceCents: 100_000,
      transactions: [
        tx({ amountCents: 180_000, date: '2026-12-20', status: 'pending', category: 'Moradia' }),
        tx({ type: 'income', category: 'Salário', amountCents: 30_000, date: '2026-12-22', status: 'pending' }),
        // Cartão pendente é fatura, não pendência de conta.
        tx({ amountCents: 999_000, date: '2026-12-20', status: 'pending', cardId: 'c1' }),
      ],
    });
    const shortfall = insights.find((i) => i.id === 'pending-shortfall');
    expect(shortfall?.tone).toBe('danger');
    expect(shortfall?.text.replace(/\u00a0/g, ' ')).toContain('Faltam R$ 500,00');
  });

  test('sobra diária dos orçamentos e mês futuro sem chute', () => {
    const insights = buildDashboardInsights({
      ...base,
      budgets: [{ id: 'b1', category: 'Alimentação', limitCents: 150_000 }],
      transactions: [tx({ amountCents: 60_000, date: '2026-12-10' })],
    });
    const daily = insights.find((i) => i.id === 'daily-allowance');
    // Restam 900 em 15 dias (17..31) = 60/dia.
    expect(daily?.text.replace(/\u00a0/g, ' ')).toContain('R$ 900,00');
    expect(daily?.text.replace(/\u00a0/g, ' ')).toContain('R$ 60,00/dia');

    expect(
      buildDashboardInsights({
        ...base,
        selectedMonth: '2027-01',
        transactions: [tx({ amountCents: 60_000, date: '2027-01-10' })],
      })
    ).toEqual([]);
  });

  test('composição do resultado: cartão e pendentes separados', () => {
    expect(
      monthResultComposition([
        tx({ amountCents: 10_000, cardId: 'c1', status: 'pending' }),
        tx({ amountCents: 5_000, status: 'pending' }),
        tx({ amountCents: 7_000 }),
        tx({ type: 'income', amountCents: 99_000, status: 'pending' }),
      ])
    ).toEqual({ cardExpenseCents: 10_000, pendingExpenseCents: 15_000 });
  });
});
