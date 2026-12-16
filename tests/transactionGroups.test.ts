import { describe, expect, test } from 'bun:test';
import {
  formatTransactionDayLabel,
  groupTransactionsByDay,
  transactionNetCents,
} from '../src/utils/transactionGroups';
import type { Transaction } from '../src/types/lumen';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: partial.id ?? 'tx-1',
    title: partial.title ?? 'Lançamento',
    amountCents: partial.amountCents ?? 10_000,
    type: partial.type ?? 'expense',
    category: partial.category ?? 'Outros',
    accountId: partial.accountId ?? 'acc-1',
    date: partial.date ?? '2026-12-13',
    status: partial.status ?? 'paid',
    ...partial,
  };
}

describe('formatTransactionDayLabel', () => {
  test('rotula hoje e ontem com a data por extenso', () => {
    expect(formatTransactionDayLabel('2026-12-13', '2026-12-13')).toBe(
      'Hoje · 13 de dezembro'
    );
    expect(formatTransactionDayLabel('2026-12-12', '2026-12-13')).toBe(
      'Ontem · 12 de dezembro'
    );
  });

  test('inclui o ano quando diferente do ano atual', () => {
    expect(formatTransactionDayLabel('2026-12-10', '2026-12-13')).toBe(
      '10 de dezembro'
    );
    expect(formatTransactionDayLabel('2025-12-10', '2026-12-13')).toBe(
      '10 de dezembro de 2025'
    );
    expect(formatTransactionDayLabel('2025-12-31', '2026-01-01')).toBe(
      'Ontem · 31 de dezembro de 2025'
    );
  });
});

describe('groupTransactionsByDay', () => {
  test('agrupa por dia preservando ordem e soma o total líquido', () => {
    const groups = groupTransactionsByDay(
      [
        tx({ id: 'a', date: '2026-12-13', type: 'expense', amountCents: 13_240 }),
        tx({ id: 'b', date: '2026-12-13', type: 'expense', amountCents: 5_000 }),
        tx({ id: 'c', date: '2026-12-12', type: 'income', amountCents: 540_000 }),
        tx({ id: 'd', date: '2026-12-12', type: 'expense', amountCents: 18_200 }),
      ],
      '2026-12-13'
    );

    expect(groups.map((g) => g.date)).toEqual(['2026-12-13', '2026-12-12']);
    expect(must(groups[0]).label).toBe('Hoje · 13 de dezembro');
    expect(must(groups[0]).transactions.map((t) => t.id)).toEqual(['a', 'b']);
    expect(must(groups[0]).totalCents).toBe(-18_240);
    expect(must(groups[1]).label).toBe('Ontem · 12 de dezembro');
    expect(must(groups[1]).totalCents).toBe(521_800);
  });

  test('transferência não altera o total líquido do dia', () => {
    const groups = groupTransactionsByDay(
      [tx({ type: 'transfer', amountCents: 50_000 })],
      '2026-12-13'
    );
    expect(must(groups[0]).totalCents).toBe(0);
    expect(
      transactionNetCents({ type: 'transfer', amountCents: 50_000 })
    ).toBe(0);
  });

  test('lista vazia gera nenhum grupo', () => {
    expect(groupTransactionsByDay([], '2026-12-13')).toEqual([]);
  });
});
