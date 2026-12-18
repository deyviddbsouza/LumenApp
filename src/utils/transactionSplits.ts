import type { Transaction } from '../types/lumen';

/**
 * Lançamento dividido (split) em várias categorias.
 *
 * Modelo: uma linha por parte, ligadas por `splitGroupId`, mesma
 * data/conta/cartão/status/título, categoria e valor próprios,
 * somando exatamente o total. Como cada parte é um lançamento de
 * verdade, saldo de conta, fatura do cartão, orçamento, gráfico de
 * categorias e totais somam as partes uma única vez — nenhuma
 * agregação precisa conhecer o split. Editar/excluir trata o grupo
 * inteiro (modal e lista), para a soma nunca ficar pela metade.
 */

export interface SplitPart {
  category: string;
  amountCents: number;
}

export const MAX_SPLIT_PARTS = 10;

/** Valida as partes contra o total; devolve o erro ou null. */
export function validateSplitParts(
  parts: SplitPart[] | undefined,
  totalCents: number
): string | null {
  if (!parts || parts.length === 0) return null;
  if (parts.length < 2) {
    return 'Dividir precisa de pelo menos 2 partes.';
  }
  if (parts.length > MAX_SPLIT_PARTS) {
    return `Dividir aceita no máximo ${MAX_SPLIT_PARTS} partes.`;
  }
  let sum = 0;
  const seen = new Set<string>();
  for (const part of parts) {
    if (!part.category?.trim()) return 'Cada parte precisa de uma categoria.';
    if (!Number.isInteger(part.amountCents) || part.amountCents <= 0) {
      return 'Cada parte precisa de um valor maior que zero.';
    }
    const key = part.category.trim().toLowerCase();
    if (seen.has(key)) {
      return 'Use cada categoria uma vez só na divisão.';
    }
    seen.add(key);
    sum += part.amountCents;
  }
  if (sum !== totalCents) {
    return 'A soma das partes precisa ser igual ao valor total.';
  }
  return null;
}

/**
 * Expande a base nas linhas das partes. Sem partes válidas devolve
 * null (lançamento comum). Parcelado/recorrente/transferência não
 * dividem: a combinação distorceria fatura/geração — quem chama
 * bloqueia antes; aqui é a última guarda.
 */
export function expandSplit(
  base: Omit<Transaction, 'id'>,
  parts: SplitPart[] | undefined,
  groupId: string,
  makeId: () => string
): Transaction[] | null {
  if (!parts || parts.length < 2) return null;
  if (validateSplitParts(parts, base.amountCents)) return null;
  if (base.type === 'transfer' || base.installmentTotal || base.isRecurring) {
    return null;
  }
  return parts.map((part) => ({
    ...base,
    id: makeId(),
    category: part.category.trim(),
    amountCents: part.amountCents,
    splitGroupId: groupId,
  }));
}

/** Partes do grupo de uma linha (ela inclusa); avulso = só ela. */
export function splitGroupMembers(
  transactions: Transaction[],
  tx: Pick<Transaction, 'id' | 'splitGroupId'>
): Transaction[] {
  if (!tx.splitGroupId) {
    const self = transactions.find((t) => t.id === tx.id);
    return self ? [self] : [];
  }
  return transactions.filter((t) => t.splitGroupId === tx.splitGroupId);
}

export function splitGroupTotalCents(members: Transaction[]): number {
  return members.reduce((sum, t) => sum + t.amountCents, 0);
}
