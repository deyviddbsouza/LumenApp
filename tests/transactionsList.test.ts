import { describe, expect, test } from 'bun:test';
import {
  buildTransactionsCsv,
  csvAmountCell,
  csvTextCell,
  matchesTransactionSearch,
  normalizeSearchText,
  pageSlice,
  pendingDueBadge,
  TRANSACTIONS_PAGE_SIZE,
} from '../src/utils/transactionsList';
import type { Transaction } from '../src/types/lumen';

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  title: 'Café da manhã',
  amountCents: 15000,
  type: 'expense',
  category: 'Alimentação',
  accountId: 'acc-1',
  date: '2026-12-10',
  status: 'paid',
  ...overrides,
});

describe('busca sem acento e por valor', () => {
  test('normalize remove acentos e caixa', () => {
    expect(normalizeSearchText('  Café AÇAÍ ')).toBe('cafe acai');
  });

  test('"cafe" encontra "Café" e "alimentacao" encontra a categoria', () => {
    expect(matchesTransactionSearch(tx(), 'cafe')).toBe(true);
    expect(matchesTransactionSearch(tx(), 'alimentacao')).toBe(true);
    expect(matchesTransactionSearch(tx(), 'CAFÉ')).toBe(true);
    expect(matchesTransactionSearch(tx(), 'mercado')).toBe(false);
  });

  test('busca no texto extra (conta/cartão) também sem acento', () => {
    expect(matchesTransactionSearch(tx(), 'itau', 'Itaú · Conta')).toBe(true);
  });

  test('valor: 150, 150,00 e R$ 150 encontram R$ 150,00', () => {
    expect(matchesTransactionSearch(tx(), '150')).toBe(true);
    expect(matchesTransactionSearch(tx(), '150,00')).toBe(true);
    expect(matchesTransactionSearch(tx(), 'R$ 150')).toBe(true);
    expect(matchesTransactionSearch(tx(), '151')).toBe(false);
  });

  test('valor com milhar: 1.250 encontra R$ 1.250,00', () => {
    const big = tx({ amountCents: 125000 });
    expect(matchesTransactionSearch(big, '1.250')).toBe(true);
    expect(matchesTransactionSearch(big, '1250')).toBe(true);
    expect(matchesTransactionSearch(big, '1.250,00')).toBe(true);
  });

  test('consulta vazia casa com tudo; texto com número não vira valor', () => {
    expect(matchesTransactionSearch(tx(), '  ')).toBe(true);
    expect(matchesTransactionSearch(tx(), 'cafe150')).toBe(false);
  });
});

describe('selo de pendência', () => {
  const today = '2026-12-15';

  test('pendente vencido mostra dias de atraso', () => {
    expect(
      pendingDueBadge(tx({ status: 'pending', date: '2026-12-14' }), today)
    ).toEqual({ kind: 'overdue', days: 1, label: 'Atrasado há 1 dia' });
    expect(
      pendingDueBadge(tx({ status: 'pending', date: '2026-11-25' }), today)
    ).toEqual({ kind: 'overdue', days: 20, label: 'Atrasado há 20 dias' });
  });

  test('vence hoje, futuro e pago não têm selo de atraso', () => {
    expect(
      pendingDueBadge(tx({ status: 'pending', date: today }), today)?.label
    ).toBe('Vence hoje');
    expect(
      pendingDueBadge(tx({ status: 'pending', date: '2026-12-20' }), today)
    ).toBeNull();
    expect(
      pendingDueBadge(tx({ status: 'paid', date: '2026-12-01' }), today)
    ).toBeNull();
  });

  test('compra no cartão pendente não é "atrasada" (está na fatura)', () => {
    expect(
      pendingDueBadge(
        tx({ status: 'pending', date: '2026-11-01', cardId: 'card-1' }),
        today
      )
    ).toBeNull();
  });
});

describe('paginação', () => {
  test('recorta 50 por vez sem passar do total', () => {
    const items = Array.from({ length: 120 }, (_, i) => i);
    expect(pageSlice(items, TRANSACTIONS_PAGE_SIZE)).toHaveLength(50);
    expect(pageSlice(items, 100)).toHaveLength(100);
    expect(pageSlice(items, 500)).toHaveLength(120);
    expect(pageSlice(items, 0)).toHaveLength(0);
  });
});

describe('CSV para Excel brasileiro', () => {
  test('separador ;, vírgula decimal, BOM e data DD/MM/AAAA', () => {
    const csv = buildTransactionsCsv([
      tx({ date: '2026-12-10', amountCents: 123456 }),
      tx({
        title: 'Salário',
        type: 'income',
        category: 'Salário',
        amountCents: 500000,
        date: '2026-12-05',
      }),
    ]);
    const lines = csv.split('\n');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines[0]).toBe(
      '\uFEFFData;Descrição;Categoria;Tipo;Situação;Valor (BRL)'
    );
    expect(lines[1]).toBe(
      '10/12/2026;Café da manhã;Alimentação;Despesa;Pago/Efetivado;-1234,56'
    );
    expect(lines[2]).toContain(';5000,00');
    expect(csv).not.toContain('1234.56');
  });

  test('protege contra injeção de fórmula', () => {
    expect(csvTextCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvTextCell('+2+2')).toBe("'+2+2");
    expect(csvTextCell('-2+2')).toBe("'-2+2");
    expect(csvTextCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvTextCell('Mercado')).toBe('Mercado');
    const csv = buildTransactionsCsv([tx({ title: '=HYPERLINK("x")' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });

  test('escape de ; e aspas no texto', () => {
    expect(csvTextCell('a;b')).toBe('"a;b"');
    expect(csvTextCell('disse "oi"')).toBe('"disse ""oi"""');
  });

  test('valor em centavos vira decimal com vírgula', () => {
    expect(csvAmountCell(0)).toBe('0,00');
    expect(csvAmountCell(5)).toBe('0,05');
    expect(csvAmountCell(-15000)).toBe('-150,00');
    expect(csvAmountCell(123456789)).toBe('1234567,89');
  });
});
