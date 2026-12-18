import { lumenDb } from '../db.ts';
import type { Transaction } from '../../src/types/lumen.ts';
import {
  isNonEmptyString,
  isPositiveCents,
  isValidCents,
  isValidISODate,
} from '../http.ts';

/* ---------------- VALIDAÇÃO DE INTEGRIDADE ---------------- */
export async function loadUserRefs(userId: string) {
  const data = await lumenDb.getUserData(userId);
  return {
    accountIds: new Set(data.accounts.map((a) => a.id)),
    cardIds: new Set(data.cards.map((c) => c.id)),
  };
}

export type ParsedTransactionInput = Omit<Transaction, 'id'> & {
  /** Semântica do valor parcelado (só na criação; não é gravada). */
  installmentAmountMode?: 'total' | 'installment';
  /** Escopo de edição de parcela em grupo (só no PUT; não é gravado). */
  installmentScope?: 'single' | 'future' | 'all';
};

export function parseTransactionInput(
  b: Record<string, unknown>,
  refs: { accountIds: Set<string>; cardIds: Set<string> }
): ParsedTransactionInput | string {
  if (!isNonEmptyString(b.title)) return 'Informe o título do lançamento.';
  if (!isPositiveCents(b.amountCents)) {
    return 'Valor inválido: informe um valor maior que zero.';
  }
  if (!isValidISODate(b.date)) return 'Data inválida.';
  const type = b.type;
  if (type !== 'income' && type !== 'expense' && type !== 'transfer') {
    return 'Tipo de lançamento inválido.';
  }
  if (b.status !== undefined && b.status !== 'paid' && b.status !== 'pending') {
    return 'Status inválido.';
  }
  const accountId = typeof b.accountId === 'string' ? b.accountId : '';
  const targetAccountId = isNonEmptyString(b.targetAccountId)
    ? b.targetAccountId
    : undefined;
  const cardId = isNonEmptyString(b.cardId) ? b.cardId : undefined;

  if (cardId && !refs.cardIds.has(cardId)) return 'Cartão não encontrado.';
  if (type === 'transfer') {
    if (!refs.accountIds.has(accountId)) return 'Conta de origem não encontrada.';
    if (!targetAccountId || !refs.accountIds.has(targetAccountId)) {
      return 'Conta de destino não encontrada.';
    }
    if (targetAccountId === accountId) {
      return 'A conta de destino precisa ser diferente da origem.';
    }
    if (cardId) return 'Transferência não pode usar cartão de crédito.';
  } else {
    if (accountId && !refs.accountIds.has(accountId)) {
      return 'Conta não encontrada.';
    }
    if (!accountId && !cardId) return 'Informe a conta ou o cartão.';
    if (targetAccountId) return 'Destino só é permitido em transferências.';
  }

  const installmentCurrent =
    b.installmentCurrent === undefined ? undefined : b.installmentCurrent;
  const installmentTotal =
    b.installmentTotal === undefined ? undefined : b.installmentTotal;
  for (const value of [installmentCurrent, installmentTotal]) {
    if (
      value !== undefined &&
      (!isValidCents(value) || value < 1 || value > 60)
    ) {
      return 'Parcelas inválidas.';
    }
  }
  if (
    typeof installmentCurrent === 'number' &&
    typeof installmentTotal === 'number' &&
    installmentCurrent > installmentTotal
  ) {
    return 'Parcela atual maior que o total de parcelas.';
  }
  if (
    b.installmentAmountMode !== undefined &&
    b.installmentAmountMode !== 'total' &&
    b.installmentAmountMode !== 'installment'
  ) {
    return 'Modo de valor da parcela inválido.';
  }
  if (
    b.installmentScope !== undefined &&
    b.installmentScope !== 'single' &&
    b.installmentScope !== 'future' &&
    b.installmentScope !== 'all'
  ) {
    return 'Escopo de parcelas inválido.';
  }

  const notes = isNonEmptyString(b.notes)
    ? b.notes.trim().slice(0, 500)
    : undefined;
  // Identificador externo (FITID): campo dedicado; cliente antigo que só
  // grava "FITID:..." nas notas continua dedupado pelo servidor.
  let externalId: string | undefined;
  if (b.externalId !== undefined && b.externalId !== null && b.externalId !== '') {
    if (
      typeof b.externalId !== 'string' ||
      !/^[^\s·]{1,255}$/.test(b.externalId.trim())
    ) {
      return 'Identificador externo inválido.';
    }
    externalId = b.externalId.trim();
  } else if (notes) {
    externalId = notes.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255);
  }

  return {
    title: b.title.trim().slice(0, 160),
    amountCents: b.amountCents,
    type,
    category: isNonEmptyString(b.category) ? b.category.trim().slice(0, 80) : 'Outros',
    accountId,
    targetAccountId,
    cardId,
    date: b.date,
    status: b.status === 'pending' ? 'pending' : 'paid',
    isRecurring: Boolean(b.isRecurring),
    installmentCurrent:
      typeof installmentCurrent === 'number' ? installmentCurrent : undefined,
    installmentTotal:
      typeof installmentTotal === 'number' ? installmentTotal : undefined,
    installmentAmountMode:
      b.installmentAmountMode === 'total' ||
      b.installmentAmountMode === 'installment'
        ? b.installmentAmountMode
        : undefined,
    installmentScope:
      b.installmentScope === 'single' ||
      b.installmentScope === 'future' ||
      b.installmentScope === 'all'
        ? b.installmentScope
        : undefined,
    notes,
    externalId,
  };
}
