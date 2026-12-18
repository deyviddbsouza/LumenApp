import type { Account, Transaction } from '../types/lumen.ts';
import {
  isSaneISODateString,
  isValidISODateString,
  SANE_YEAR_MAX,
  SANE_YEAR_MIN,
} from './recurringOccurrences.ts';

/** Categoria do lançamento de ajuste de saldo (não é gasto/ganho). */
export const BALANCE_ADJUSTMENT_CATEGORY = 'Ajuste de saldo';

export function isBalanceAdjustmentTx(
  tx: Pick<Transaction, 'isBalanceAdjustment'>
): boolean {
  return Boolean(tx.isBalanceAdjustment);
}

/**
 * Data do lançamento de ajuste: precisa ser data real dentro da
 * faixa sã de anos. Data inválida é erro de entrada (400), nunca
 * um ajuste silencioso "para hoje" nem um lançamento no ano 0001.
 */
export function isValidBalanceAdjustmentDate(value: unknown): value is string {
  return isSaneISODateString(value);
}

const RECONCILED_AT_REGEX =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * `reconciledAt` válido de verdade: timestamp ISO completo, data
 * real, hora/minuto/segundo dentro do relógio e ano na faixa sã.
 * O formato solto anterior aceitava "9999-99-99T99:99:99...", que
 * só quebrava no banco (timestamptz) virando 500 — aqui vira 400
 * na entrada, com mensagem clara.
 */
export function isValidReconciledAt(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = RECONCILED_AT_REGEX.exec(value.trim());
  if (!match) return false;
  const [, datePart, hourRaw, minuteRaw, secondRaw] = match;
  if (!datePart || !isValidISODateString(datePart)) return false;
  const year = Number(datePart.slice(0, 4));
  if (year < SANE_YEAR_MIN || year > SANE_YEAR_MAX) return false;
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  const second = Number(secondRaw);
  if (hour > 23 || minute > 59 || second > 59) return false;
  const offset = match[6];
  if (offset && offset !== 'Z') {
    const offsetHour = Number(offset.slice(1, 3));
    const offsetMinute = Number(offset.slice(4, 6));
    if (offsetHour > 14 || offsetMinute > 59) return false;
  }
  return Number.isFinite(Date.parse(value.trim()));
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
