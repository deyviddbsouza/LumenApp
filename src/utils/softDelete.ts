import type { Transaction } from '../types/lumen';

/**
 * Soft delete de transações: excluir marca `deletedAt` em vez de apagar,
 * para o Desfazer restaurar o MESMO id (vínculos como parcelas seguem
 * válidos). Lançamento com `deletedAt` é invisível em listas, saldos,
 * fatura, planejamento, exportação e detecção de duplicados da
 * importação — ou seja, reimportar o extrato recria o lançamento em vez
 * de tratá-lo como já existente. Depois do prazo de retenção ele é
 * apagado de vez (purge oportunista, sem cron).
 */
export const SOFT_DELETE_RETENTION_DAYS = 30;

export function isVisibleTransaction(tx: Transaction): boolean {
  return !tx.deletedAt;
}

export function visibleTransactions(txs: Transaction[]): Transaction[] {
  return txs.filter(isVisibleTransaction);
}

/** Corte do purge: excluídos antes deste instante são apagados de vez. */
export function softDeleteCutoffISO(
  now: Date = new Date(),
  retentionDays: number = SOFT_DELETE_RETENTION_DAYS
): string {
  return new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
}

export function isPurgeableTransaction(
  tx: Transaction,
  cutoffISO: string
): boolean {
  return Boolean(tx.deletedAt && tx.deletedAt < cutoffISO);
}

/**
 * Marca o lançamento como excluído. Idempotente: se já estava excluído,
 * mantém o `deletedAt` original (não estende a retenção). Retorna a nova
 * lista e se algo mudou.
 */
export function softDeleteInList(
  txs: Transaction[],
  txId: string,
  nowISO: string = new Date().toISOString()
): { transactions: Transaction[]; changed: boolean } {
  let changed = false;
  const transactions = txs.map((tx) => {
    if (tx.id !== txId || tx.deletedAt) return tx;
    changed = true;
    return { ...tx, deletedAt: nowISO };
  });
  return { transactions, changed };
}

/**
 * Restaura o lançamento com o mesmo id, limpando `deletedAt`.
 * Retorna `restored: null` se o id não existe na lista do usuário
 * (inexistente ou de outro dono — as listas são isoladas por usuário).
 */
export function restoreInList(
  txs: Transaction[],
  txId: string
): { transactions: Transaction[]; restored: Transaction | null } {
  let restored: Transaction | null = null;
  const transactions = txs.map((tx) => {
    if (tx.id !== txId) return tx;
    const { deletedAt: _deletedAt, ...rest } = tx;
    restored = rest;
    return rest;
  });
  return { transactions, restored };
}

/** Remove de vez os soft-deleted além da retenção. */
export function purgeExpiredInList(
  txs: Transaction[],
  cutoffISO: string = softDeleteCutoffISO()
): { transactions: Transaction[]; purged: number } {
  const transactions = txs.filter((tx) => !isPurgeableTransaction(tx, cutoffISO));
  return { transactions, purged: txs.length - transactions.length };
}
