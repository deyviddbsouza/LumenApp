import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  isVisibleTransaction,
  purgeExpiredInList,
  restoreInList,
  softDeleteCutoffISO,
  softDeleteInList,
  visibleTransactions,
  SOFT_DELETE_RETENTION_DAYS,
} from '../src/utils/softDelete';
import type { Transaction } from '../src/types/lumen';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

const tx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  title: 'Parcela do celular',
  amountCents: 25000,
  type: 'expense',
  category: 'Compras',
  accountId: '',
  cardId: 'card-1',
  date: '2026-12-10',
  status: 'pending',
  installmentCurrent: 3,
  installmentTotal: 10,
  ...overrides,
});

describe('soft delete de transações', () => {
  test('excluir some das listas/saldos (só visíveis contam)', () => {
    const list = [tx(), tx({ id: 'tx-2', amountCents: 10000 })];
    const { transactions, changed } = softDeleteInList(
      list,
      'tx-1',
      '2026-12-15T00:00:00.000Z'
    );
    expect(changed).toBe(true);
    expect(transactions).toHaveLength(2); // linha continua guardada
    expect(visibleTransactions(transactions).map((t) => t.id)).toEqual(['tx-2']);
    expect(isVisibleTransaction(must(transactions[0]))).toBe(false);
    const visibleTotal = visibleTransactions(transactions).reduce(
      (sum, t) => sum + t.amountCents,
      0
    );
    expect(visibleTotal).toBe(10000);
  });

  test('excluir de novo é idempotente e não estende a retenção', () => {
    const first = softDeleteInList([tx()], 'tx-1', '2026-12-15T00:00:00.000Z');
    const second = softDeleteInList(
      first.transactions,
      'tx-1',
      '2026-12-20T00:00:00.000Z'
    );
    expect(second.changed).toBe(false);
    expect(must(second.transactions[0]).deletedAt).toBe('2026-12-15T00:00:00.000Z');
  });

  test('restaurar volta com o MESMO id e os vínculos (parcelas)', () => {
    const deleted = softDeleteInList(
      [tx()],
      'tx-1',
      '2026-12-15T00:00:00.000Z'
    ).transactions;
    const { transactions, restored } = restoreInList(deleted, 'tx-1');
    expect(restored?.id).toBe('tx-1');
    expect(restored?.installmentCurrent).toBe(3);
    expect(restored?.installmentTotal).toBe(10);
    expect(restored?.cardId).toBe('card-1');
    expect(restored?.deletedAt).toBeUndefined();
    expect(visibleTransactions(transactions)).toHaveLength(1);
  });

  test('restaurar id inexistente (ou de outro dono) não restaura nada', () => {
    // As listas são isoladas por usuário: id de outro dono simplesmente
    // não está na lista — o servidor responde 404 nesse caso.
    const mine = [tx()];
    const { transactions, restored } = restoreInList(mine, 'tx-de-outro-dono');
    expect(restored).toBeNull();
    expect(transactions).toEqual(mine);
  });

  test('purge apaga de vez só além da retenção de 30 dias', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    const cutoff = softDeleteCutoffISO(now);
    expect(SOFT_DELETE_RETENTION_DAYS).toBe(30);
    const list = [
      tx({ id: 'velha', deletedAt: '2026-11-14T11:59:59.000Z' }), // > 30d
      tx({ id: 'recente', deletedAt: '2026-12-14T12:00:00.000Z' }),
      tx({ id: 'visivel' }),
    ];
    const { transactions, purged } = purgeExpiredInList(list, cutoff);
    expect(purged).toBe(1);
    expect(transactions.map((t) => t.id)).toEqual(['recente', 'visivel']);
  });

  test('migração 003 é idempotente e cria coluna + índice parcial', () => {
    const sql = readFileSync(
      new URL(
        '../supabase/migrations/003_lumen_transactions_soft_delete.sql',
        import.meta.url
      ),
      'utf8'
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ');
    expect(sql).toContain('CREATE INDEX IF NOT EXISTS idx_lumen_tx_deleted_at');
    expect(sql).toContain('WHERE deleted_at IS NOT NULL');
  });

  test('bootstrap Postgres também cria coluna e índice parcial', () => {
    const schema = readFileSync(
      new URL('../server/schema.ts', import.meta.url),
      'utf8'
    );
    expect(schema).toContain(
      'ALTER TABLE public.lumen_transactions ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;'
    );
    expect(schema).toContain('idx_lumen_tx_deleted_at');
    expect(schema).toContain('WHERE deleted_at IS NOT NULL');
  });
});
