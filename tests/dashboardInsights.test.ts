import { describe, expect, test } from 'bun:test';
import {
  buildMonthlyEvolution,
  cardLimitUsagePct,
  compareMonthTotals,
  computeAccountBalancesCents,
  monthComparisonLabel,
  monthNamePt,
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
