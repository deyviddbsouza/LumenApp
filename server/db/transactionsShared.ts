import type { Transaction } from '../../src/types/lumen.ts';
import { DbHttpError } from './shared.ts';

/**
 * FITID efetivo: campo dedicado ou, em registros/clientes antigos, o
 * marcador "FITID:..." nas notas. É a chave de dedup da importação.
 */
export function effectiveExternalId(tx: Transaction): string | undefined {
  return tx.externalId ?? tx.notes?.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255);
}

export function withEffectiveExternalId(tx: Transaction): Transaction {
  const externalId = effectiveExternalId(tx);
  return externalId === tx.externalId ? tx : { ...tx, externalId };
}

export function duplicateExternalIdError(): DbHttpError {
  return new DbHttpError(
    409,
    'Já existe um lançamento com este identificador externo.'
  );
}

export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === '23505'
  );
}

/** Repositório de transações: CRUD, bulk/importação, soft-delete e purge. */

export function transactionPayload(userId: string, tx: Transaction) {
  return {
    id: tx.id,
    user_id: userId,
    title: tx.title,
    amount_cents: tx.amountCents,
    type: tx.type,
    category: tx.category,
    account_id: tx.accountId,
    target_account_id: tx.targetAccountId ?? null,
    card_id: tx.cardId ?? null,
    date: tx.date,
    status: tx.status,
    is_recurring: Boolean(tx.isRecurring),
    installment_current: tx.installmentCurrent ?? null,
    installment_total: tx.installmentTotal ?? null,
    installment_group_id: tx.installmentGroupId ?? null,
    recurrence_source_id: tx.recurrenceSourceId ?? null,
    recurrence_occurrence_date: tx.recurrenceOccurrenceDate ?? null,
    split_group_id: tx.splitGroupId ?? null,
    reconciled_at: tx.reconciledAt ?? null,
    is_balance_adjustment: Boolean(tx.isBalanceAdjustment),
    notes: tx.notes ?? null,
    external_id: effectiveExternalId(tx) ?? null,
    updated_at: new Date().toISOString(),
  };
}
