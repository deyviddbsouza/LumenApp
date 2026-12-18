import type { Account, Transaction } from '../types/lumen';
import { shiftMonthKey } from './formatters';

const MONTH_NAMES_PT = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** Nome do mês (pt-BR, minúsculo) a partir de uma chave "YYYY-MM". */
export function monthNamePt(monthKey: string): string {
  const month = Number(monthKey.slice(5, 7));
  return MONTH_NAMES_PT[month - 1] ?? monthKey;
}

/** Chave do mês anterior a "YYYY-MM" (trata virada de ano). */
export function previousMonthKey(monthKey: string): string {
  return shiftMonthKey(monthKey, -1);
}

export interface MonthComparison {
  /** Variação percentual arredondada; null quando não há base de comparação. */
  pct: number | null;
  direction: 'up' | 'down' | 'same' | 'none';
}

/**
 * Compara o total do mês atual com o do mês anterior (centavos).
 * Sem dados no mês anterior (0) e com dados agora: sem percentual
 * (direction 'none') — não inventa "+100%".
 */
export function compareMonthTotals(
  currentCents: number,
  previousCents: number
): MonthComparison {
  if (previousCents === 0) {
    return currentCents === 0
      ? { pct: 0, direction: 'same' }
      : { pct: null, direction: 'none' };
  }
  const pct = Math.round(
    ((currentCents - previousCents) / Math.abs(previousCents)) * 100
  );
  if (pct === 0) return { pct: 0, direction: 'same' };
  return { pct, direction: pct > 0 ? 'up' : 'down' };
}

/**
 * Texto da comparação, ex.: "despesas 12% maiores que em novembro".
 * Retorna null quando não há base (mês anterior zerado com dados agora).
 */
export function monthComparisonLabel(
  kind: 'receitas' | 'despesas',
  currentCents: number,
  previousCents: number,
  previousMonthKeyValue: string
): string | null {
  const { pct, direction } = compareMonthTotals(currentCents, previousCents);
  const month = monthNamePt(previousMonthKeyValue);
  if (direction === 'none' || pct === null) return null;
  if (direction === 'same') return `${kind} iguais às de ${month}`;
  const adjective = direction === 'up' ? 'maiores' : 'menores';
  return `${kind} ${Math.abs(pct)}% ${adjective} que em ${month}`;
}

export interface MonthResultVariation {
  /** Diferença do resultado (receitas − despesas) vs mês anterior. */
  deltaCents: number;
  /**
   * Variação percentual; null sem base sã: resultado anterior
   * zerado/negativo (percentual sobre base negativa engana) ou
   * variação tão grande que o percentual vira ruído (>999%).
   * Nesses casos quem informa é o delta em reais.
   */
  pct: number | null;
}

/**
 * Variação do resultado do mês selecionado contra o mês anterior.
 * É fluxo contra fluxo — não é variação do saldo (estoque), que
 * também depende de pendentes, cartão e transferências.
 */
export function monthResultVariation(
  currentNetCents: number,
  previousNetCents: number
): MonthResultVariation {
  const deltaCents = currentNetCents - previousNetCents;
  if (previousNetCents <= 0 || deltaCents === 0) {
    return { deltaCents, pct: null };
  }
  const pct = Math.round((deltaCents / previousNetCents) * 100);
  return { deltaCents, pct: pct === 0 || Math.abs(pct) > 999 ? null : pct };
}

export interface PendingAccountTotals {
  /** Despesas pendentes em contas (fora do cartão): ainda não saíram do saldo. */
  expenseCents: number;
  /** Receitas pendentes em contas: ainda não entraram no saldo. */
  incomeCents: number;
}

/** Pendências que afetam as contas (cartão fica na fatura, fora daqui). */
export function pendingAccountTotalsCents(
  transactions: Transaction[]
): PendingAccountTotals {
  let expenseCents = 0;
  let incomeCents = 0;
  for (const tx of transactions) {
    if (tx.status !== 'pending' || tx.cardId) continue;
    if (tx.type === 'expense') expenseCents += tx.amountCents;
    else if (tx.type === 'income') incomeCents += tx.amountCents;
  }
  return { expenseCents, incomeCents };
}

export interface MonthlyEvolutionPoint {
  monthKey: string;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
}

/**
 * Evolução histórica (realizada) de receitas × despesas: janela de
 * `months` meses terminando no mês selecionado no dashboard
 * (`endMonthKey`), em ordem cronológica. Mesma regra do Balanço
 * mensal: pendentes entram (são do mês), transferências ficam fora
 * (não são receita nem despesa). Meses sem movimentação vêm zerados
 * para a janela ter sempre o mesmo tamanho. Não é projeção.
 */
export function buildMonthlyEvolution(
  transactions: Transaction[],
  endMonthKey: string,
  months = 6
): MonthlyEvolutionPoint[] {
  const points: MonthlyEvolutionPoint[] = [];
  const byMonth = new Map<string, MonthlyEvolutionPoint>();
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const monthKey = shiftMonthKey(endMonthKey, -offset);
    const point: MonthlyEvolutionPoint = {
      monthKey,
      incomeCents: 0,
      expenseCents: 0,
      netCents: 0,
    };
    points.push(point);
    byMonth.set(monthKey, point);
  }
  for (const tx of transactions) {
    if (tx.type !== 'income' && tx.type !== 'expense') continue;
    const point = byMonth.get(tx.date.slice(0, 7));
    if (!point) continue;
    if (tx.type === 'income') point.incomeCents += tx.amountCents;
    else point.expenseCents += tx.amountCents;
  }
  for (const point of points) {
    point.netCents = point.incomeCents - point.expenseCents;
  }
  return points;
}

/** Percentual do limite do cartão usado pela fatura aberta (0 sem limite). */
export function cardLimitUsagePct(
  openInvoiceCents: number,
  limitCents: number
): number {
  if (limitCents <= 0) return 0;
  return Math.round((Math.max(0, openInvoiceCents) / limitCents) * 100);
}

/**
 * Saldo de todas as contas numa única passada pelas transações
 * (mesma regra de getAccountBalanceCents, sem recalcular por conta).
 */
export function computeAccountBalancesCents(
  accounts: Account[],
  transactions: Transaction[]
): Map<string, number> {
  const balances = new Map<string, number>(
    accounts.map((acc) => [acc.id, acc.initialBalanceCents])
  );
  for (const tx of transactions) {
    if (tx.status !== 'paid') continue;
    if (tx.type === 'transfer') {
      if (balances.has(tx.accountId)) {
        balances.set(tx.accountId, balances.get(tx.accountId)! - tx.amountCents);
      }
      if (tx.targetAccountId && balances.has(tx.targetAccountId)) {
        balances.set(
          tx.targetAccountId,
          balances.get(tx.targetAccountId)! + tx.amountCents
        );
      }
      continue;
    }
    // Despesas de cartão ficam na fatura até o pagamento.
    if (tx.cardId) continue;
    if (balances.has(tx.accountId)) {
      const delta = tx.type === 'income' ? tx.amountCents : -tx.amountCents;
      balances.set(tx.accountId, balances.get(tx.accountId)! + delta);
    }
  }
  return balances;
}
