import type { Account, Transaction } from '../types/lumen.ts';

/** Categoria do lançamento de ajuste de saldo (não é gasto/ganho). */
export const BALANCE_ADJUSTMENT_CATEGORY = 'Ajuste de saldo';

export function isBalanceAdjustmentTx(
  tx: Pick<Transaction, 'isBalanceAdjustment'>
): boolean {
  return Boolean(tx.isBalanceAdjustment);
}

/**
 * Saldo conferido da conta: saldo inicial + lançamentos pagos já
 * conferidos com o extrato (transferência conferida conta nos dois
 * lados). Comparar com o saldo atual mostra quanto ainda falta
 * conferir — sem inventar: sem nenhum conferido, é o inicial.
 */
export function getReconciledBalanceCents(
  account: Account,
  transactions: Transaction[]
): number {
  let balance = account.initialBalanceCents;
  for (const tx of transactions) {
    if (tx.status !== 'paid' || !tx.reconciledAt) continue;
    if (tx.type === 'transfer') {
      if (tx.accountId === account.id) balance -= tx.amountCents;
      if (tx.targetAccountId === account.id) balance += tx.amountCents;
      continue;
    }
    if (tx.cardId) continue;
    if (tx.accountId === account.id) {
      balance += tx.type === 'income' ? tx.amountCents : -tx.amountCents;
    }
  }
  return balance;
}
