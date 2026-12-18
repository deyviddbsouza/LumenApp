import type { Account, Budget, Transaction } from '../types/lumen';
import { formatBRL, shiftMonthKey } from './formatters';
import { budgetsForMonth } from './planningInsights';
import { isBalanceAdjustmentTx } from './balanceAdjustment.ts';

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
    if (tx.status !== 'pending' || tx.cardId || isBalanceAdjustmentTx(tx)) continue;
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
    if (isBalanceAdjustmentTx(tx)) continue;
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

/* ------------------------------------------------------------------ */
/* Insights acionáveis do dashboard                                    */
/* ------------------------------------------------------------------ */

export interface DashboardInsight {
  id: 'pending-shortfall' | 'category-variation' | 'daily-allowance' | 'month-gap';
  tone: 'danger' | 'warning' | 'neutral';
  text: string;
}

export interface DashboardInsightsInput {
  transactions: Transaction[];
  budgets: Budget[];
  /** Mês exibido no dashboard, "YYYY-MM". */
  selectedMonth: string;
  /** Dia de hoje no fuso local, "YYYY-MM-DD". */
  today: string;
  /** Saldo atual em contas (estoque), para a cobertura de pendências. */
  totalBalanceCents: number;
}

function lastDayOfMonth(monthKey: string): number {
  const [year = 0, month = 1] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Frases prontas e verdadeiras a partir dos dados reais — no máximo
 * 3, sem repetir os números que o hero já mostra:
 *
 * 1. Cobertura: pendências em conta até o fim do mês (vencidas
 *    incluídas) contra saldo + recebimentos pendentes no mesmo
 *    prazo. Só aparece quando falta dinheiro — é o acionável.
 * 2. Categoria que mais variou vs mês anterior, comparando o MESMO
 *    período (até o dia de hoje nos dois meses quando o mês exibido
 *    é o corrente; mês passado compara inteiro). Base sã: mês
 *    anterior ≥ R$ 100, variação ≥ R$ 50 e ≥ 15% — sem isso, nada
 *    de percentual inventado sobre base minúscula.
 * 3. Sobra diária: o que resta dos orçamentos dividido pelos dias
 *    que faltam; sem orçamentos, o resultado conhecido do mês
 *    (receitas − despesas, pendentes incluídos) por dia restante —
 *    ou quanto falta para fechar o mês no zero.
 *
 * Mês futuro não tem insight (seria chute). Mês passado só tem a
 * variação de categoria (cobertura/sobra diária são de agora).
 * Lista vazia = nada fora do ritmo; quem exibe decide o estado vazio.
 */
export function buildDashboardInsights(
  input: DashboardInsightsInput
): DashboardInsight[] {
  const { transactions, budgets, selectedMonth, today, totalBalanceCents } =
    input;
  const currentMonth = today.slice(0, 7);
  if (selectedMonth > currentMonth) return [];
  const isCurrentMonth = selectedMonth === currentMonth;
  const todayDay = Number(today.slice(8, 10)) || 1;
  const insights: DashboardInsight[] = [];

  if (isCurrentMonth) {
    const monthEnd = `${selectedMonth}-${String(
      lastDayOfMonth(selectedMonth)
    ).padStart(2, '0')}`;
    let pendingExpenseCents = 0;
    let pendingIncomeCents = 0;
    for (const tx of transactions) {
      if (tx.status !== 'pending' || tx.cardId || tx.date > monthEnd) continue;
      if (tx.type === 'expense') pendingExpenseCents += tx.amountCents;
      else if (tx.type === 'income') pendingIncomeCents += tx.amountCents;
    }
    const shortfallCents =
      pendingExpenseCents - (totalBalanceCents + pendingIncomeCents);
    if (pendingExpenseCents > 0 && shortfallCents > 0) {
      insights.push({
        id: 'pending-shortfall',
        tone: 'danger',
        text: `Faltam ${formatBRL(shortfallCents)} para cobrir as pendências até o fim do mês (${formatBRL(pendingExpenseCents)}) com saldo e recebimentos previstos.`,
      });
    }
  }

  // Variação de categoria vs mês anterior, mesmo período nos dois.
  const prevMonth = previousMonthKey(selectedMonth);
  const cutoffDay = isCurrentMonth ? todayDay : 31;
  const byCategory = new Map<string, { current: number; previous: number }>();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || isBalanceAdjustmentTx(tx)) continue;
    const month = tx.date.slice(0, 7);
    if (month !== selectedMonth && month !== prevMonth) continue;
    if (Number(tx.date.slice(8, 10)) > cutoffDay) continue;
    const entry = byCategory.get(tx.category) ?? { current: 0, previous: 0 };
    if (month === selectedMonth) entry.current += tx.amountCents;
    else entry.previous += tx.amountCents;
    byCategory.set(tx.category, entry);
  }
  let best: {
    category: string;
    deltaCents: number;
    pct: number;
  } | null = null;
  for (const [category, { current, previous }] of byCategory) {
    // Base sã: sem mês anterior relevante não há percentual honesto.
    if (previous < 10_000) continue;
    const deltaCents = current - previous;
    if (Math.abs(deltaCents) < 5_000) continue;
    const pct = Math.round((deltaCents / previous) * 100);
    if (Math.abs(pct) < 15) continue;
    if (!best || Math.abs(deltaCents) > Math.abs(best.deltaCents)) {
      best = { category, deltaCents, pct };
    }
  }
  if (best) {
    const period = isCurrentMonth ? ` até o dia ${todayDay}` : '';
    const pctText =
      Math.abs(best.pct) <= 300
        ? ` (${best.pct > 0 ? '+' : ''}${best.pct}%)`
        : '';
    insights.push({
      id: 'category-variation',
      tone: best.deltaCents > 0 ? 'warning' : 'neutral',
      text: `${best.category}: ${formatBRL(Math.abs(best.deltaCents))} ${
        best.deltaCents > 0 ? 'a mais' : 'a menos'
      } que em ${monthNamePt(prevMonth)}${period}${pctText}.`,
    });
  }

  if (isCurrentMonth) {
    const daysRemaining = lastDayOfMonth(selectedMonth) - todayDay + 1;
    const effectiveBudgets = budgetsForMonth(
      budgets,
      selectedMonth,
      transactions
    );
    if (effectiveBudgets.length > 0) {
      // Teto geral manda no total; sem ele, soma das categorias.
      // Nunca os dois juntos (dupla contagem).
      const totalBudget = effectiveBudgets.find(
        (e) => e.budget.kind === 'total'
      );
      const categoryBudgets = effectiveBudgets.filter(
        (e) => e.budget.kind !== 'total'
      );
      const totalLimit = totalBudget
        ? totalBudget.effectiveLimitCents
        : categoryBudgets.reduce((sum, e) => sum + e.effectiveLimitCents, 0);
      const totalSpent = totalBudget
        ? totalBudget.spentCents
        : categoryBudgets.reduce((sum, e) => sum + e.spentCents, 0);
      const remainingCents = totalLimit - totalSpent;
      if (remainingCents > 0 && daysRemaining > 0) {
        insights.push({
          id: 'daily-allowance',
          tone: 'neutral',
          text: `Restam ${formatBRL(remainingCents)} nos orçamentos — cerca de ${formatBRL(Math.floor(remainingCents / daysRemaining))}/dia até o fim do mês sem estourar.`,
        });
      }
    } else {
      let monthNetCents = 0;
      for (const tx of transactions) {
        if (!tx.date.startsWith(selectedMonth) || isBalanceAdjustmentTx(tx)) continue;
        if (tx.type === 'income') monthNetCents += tx.amountCents;
        else if (tx.type === 'expense') monthNetCents -= tx.amountCents;
      }
      if (monthNetCents > 0 && daysRemaining > 1) {
        insights.push({
          id: 'daily-allowance',
          tone: 'neutral',
          text: `Pelo que já está lançado, sobram ${formatBRL(monthNetCents)} no mês — cerca de ${formatBRL(Math.floor(monthNetCents / daysRemaining))}/dia até o fim do mês.`,
        });
      } else if (monthNetCents < 0) {
        insights.push({
          id: 'month-gap',
          tone: 'warning',
          text: `Faltam ${formatBRL(-monthNetCents)} para fechar o mês no zero.`,
        });
      }
    }
  }

  return insights.slice(0, 3);
}

export interface MonthResultComposition {
  /** Despesas do mês no cartão: entram no resultado, não no saldo. */
  cardExpenseCents: number;
  /** Despesas do mês ainda pendentes (conta ou cartão). */
  pendingExpenseCents: number;
}

/**
 * Do que o resultado do mês é feito, para o rótulo sob o número:
 * competência inclui cartão e pendentes, mas o saldo em contas só
 * muda quando paga — sem o rótulo, o resultado parece dinheiro em
 * conta.
 */
export function monthResultComposition(
  monthTransactions: Transaction[]
): MonthResultComposition {
  let cardExpenseCents = 0;
  let pendingExpenseCents = 0;
  for (const tx of monthTransactions) {
    if (tx.type !== 'expense' || isBalanceAdjustmentTx(tx)) continue;
    if (tx.cardId) cardExpenseCents += tx.amountCents;
    if (tx.status === 'pending') pendingExpenseCents += tx.amountCents;
  }
  return { cardExpenseCents, pendingExpenseCents };
}
