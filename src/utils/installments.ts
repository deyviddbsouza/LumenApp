import type { Transaction } from '../types/lumen';

/**
 * Parcelas futuras de verdade.
 *
 * Antes, uma compra "Notebook 3/12" era UMA linha com
 * installmentCurrent/installmentTotal: as parcelas restantes não
 * existiam, então não entravam na fatura futura, no planejamento nem
 * na evolução. Agora salvar uma compra parcelada cria uma linha por
 * parcela, ligadas por installmentGroupId.
 *
 * Decisões (menos surpreendente):
 * - Cria da parcela ATUAL em diante (3/12 → linhas 3..12). O passado
 *   não é inventado: parcelas 1 e 2 já foram pagas/fora do app e
 *   criá-las mexeria em saldo e meses fechados. Atual = 1 cria todas.
 * - Semântica do valor é explícita (installmentAmountMode):
 *   'installment' = o valor informado é o de CADA parcela (modal, e
 *   rápido "3x de 500"); 'total' = o valor é o total da compra
 *   (rápido "3600 em 12x"), dividido em centavos exatos somando o
 *   total — o resto da divisão vai 1 centavo nas primeiras parcelas.
 *   Com atual > 1 e modo 'total', divide-se o total pelas parcelas
 *   restantes? Não: divide-se pelo total de parcelas e criam-se só
 *   as restantes com esse valor — o que já foi pago não é recriado.
 * - Datas mensais a partir da data informada, com clamp no mês curto
 *   (31/jan → 28/fev → 31/mar: o dia original volta, não gruda no 28).
 * - Status: a parcela atual mantém o status informado; as futuras
 *   nascem 'pending' (são previsão/fatura futura, não pagamento).
 *   Exceção: nenhuma — mesmo se a atual vier 'paid', as futuras são
 *   pendentes até vencerem/pagarem.
 */

export type InstallmentAmountMode = 'installment' | 'total';
export type InstallmentScope = 'single' | 'future' | 'all';

export const MAX_INSTALLMENTS = 60;

export function isInstallmentScope(value: unknown): value is InstallmentScope {
  return value === 'single' || value === 'future' || value === 'all';
}

/** Soma meses a uma data ISO com clamp do dia no mês de destino. */
export function addMonthsClamped(isoDate: string, months: number): string {
  const [yearRaw, monthRaw, dayRaw] = isoDate.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDay);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${targetYear}-${pad(targetMonth)}-${pad(targetDay)}`;
}

/**
 * Valores (centavos) das parcelas current..total.
 * 'installment': todas iguais ao valor informado.
 * 'total': total dividido pelo número total de parcelas; as parcelas
 * criadas somam a fatia restante, com centavos exatos (resto de 1
 * centavo nas primeiras parcelas da compra inteira).
 */
export function installmentAmountsCents(args: {
  amountCents: number;
  current: number;
  total: number;
  mode: InstallmentAmountMode;
}): number[] {
  const { amountCents, current, total, mode } = args;
  const count = total - current + 1;
  if (count <= 0) return [];
  if (mode === 'installment') return Array.from({ length: count }, () => amountCents);
  const base = Math.floor(amountCents / total);
  const remainder = amountCents - base * total;
  const amounts: number[] = [];
  for (let n = current; n <= total; n += 1) {
    amounts.push(base + (n <= remainder ? 1 : 0));
  }
  return amounts;
}

export interface ExpandInstallmentsArgs {
  /** Lançamento base (sem id): a parcela atual como informada. */
  base: Omit<Transaction, 'id'>;
  mode: InstallmentAmountMode;
  groupId: string;
  makeId: () => string;
}

/**
 * Expande a compra parcelada nas linhas current..total. Devolve null
 * quando não é parcelamento expansível (sem total, total < 2, atual
 * inválida ou atual == total — nesse caso é uma linha só, como hoje).
 */
export function expandInstallments(
  args: ExpandInstallmentsArgs
): Transaction[] | null {
  const { base, mode, groupId, makeId } = args;
  const total = base.installmentTotal;
  const current = base.installmentCurrent ?? 1;
  if (
    total === undefined ||
    !Number.isInteger(total) ||
    total < 2 ||
    total > MAX_INSTALLMENTS ||
    !Number.isInteger(current) ||
    current < 1 ||
    current >= total ||
    base.type === 'transfer'
  ) {
    return null;
  }
  const amounts = installmentAmountsCents({
    amountCents: base.amountCents,
    current,
    total,
    mode,
  });
  return amounts.map((amountCents, index) => {
    const n = current + index;
    return {
      ...base,
      id: makeId(),
      amountCents,
      date: addMonthsClamped(base.date, index),
      status: index === 0 ? base.status : 'pending',
      installmentCurrent: n,
      installmentTotal: total,
      installmentGroupId: groupId,
      // FITID é da linha importada; parcela gerada não herda dedup.
      externalId: undefined,
    } satisfies Transaction;
  });
}

/**
 * Linhas do mesmo grupo atingidas por um escopo, a partir da linha
 * tocada. Sem grupo (lançamento antigo com installmentTotal solto),
 * o escopo é sempre só a própria linha — nada é migrado em silêncio.
 */
export function installmentScopeTargets<T extends Transaction>(
  transactions: T[],
  target: T,
  scope: InstallmentScope
): T[] {
  if (!target.installmentGroupId || scope === 'single') return [target];
  const group = transactions.filter(
    (t) => t.installmentGroupId === target.installmentGroupId && !t.deletedAt
  );
  if (scope === 'all') return group.length > 0 ? group : [target];
  const from = target.installmentCurrent ?? 1;
  const future = group.filter((t) => (t.installmentCurrent ?? 1) >= from);
  return future.length > 0 ? future : [target];
}

/** Quantas parcelas do grupo existem (para a UI oferecer escopo). */
export function installmentGroupSize(
  transactions: Transaction[],
  target: Transaction
): number {
  if (!target.installmentGroupId) return 1;
  return transactions.filter(
    (t) => t.installmentGroupId === target.installmentGroupId && !t.deletedAt
  ).length;
}
