import type { Budget, Goal, GoalContributionRecord, Transaction } from '../types/lumen';
import { isBalanceAdjustmentTx } from './balanceAdjustment.ts';

const MONTH_NAMES_PT = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export function daysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

export type BudgetRiskStatus = 'over' | 'near' | 'ok';

export interface BudgetPace {
  status: BudgetRiskStatus;
  pct: number;
  /** Só no mês corrente: onde o gasto "deveria" estar hoje (0–100). */
  expectedPct: number | null;
  isCurrentMonth: boolean;
  /**
   * Frase de ritmo (mês corrente, sem estourar). Ex.:
   * "no ritmo atual, vai passar em ~8 dias" / "dentro do ritmo do mês".
   * null fora do mês corrente ou já estourado.
   */
  paceLabel: string | null;
  /** Dias até passar do teto no ritmo atual; null se não passa no mês. */
  daysToExceed: number | null;
}

/**
 * Ritmo de gasto de um orçamento. O marcador esperado é
 * dia atual ÷ dias do mês (só faz sentido no mês corrente).
 * A projeção usa a média diária até hoje (centavos/dia).
 */
export function budgetPace(
  spentCents: number,
  limitCents: number,
  selectedMonth: string,
  todayISO: string
): BudgetPace {
  const pct =
    limitCents > 0 ? Math.round((spentCents / limitCents) * 100) : 0;
  const isOver = limitCents > 0 && spentCents > limitCents;
  const status: BudgetRiskStatus = isOver
    ? 'over'
    : pct >= 85
      ? 'near'
      : 'ok';
  const isCurrentMonth = selectedMonth === todayISO.slice(0, 7);
  if (!isCurrentMonth || limitCents <= 0) {
    return {
      status,
      pct,
      expectedPct: null,
      isCurrentMonth,
      paceLabel: null,
      daysToExceed: null,
    };
  }
  const day = Number(todayISO.slice(8, 10)) || 1;
  const totalDays = daysInMonth(selectedMonth);
  const expectedPct = Math.round((day / totalDays) * 100);
  if (isOver) {
    return { status, pct, expectedPct, isCurrentMonth, paceLabel: null, daysToExceed: 0 };
  }
  if (spentCents <= 0) {
    return {
      status,
      pct,
      expectedPct,
      isCurrentMonth,
      paceLabel: 'dentro do ritmo do mês',
      daysToExceed: null,
    };
  }
  const dailyRate = spentCents / day;
  const projectedCents = dailyRate * totalDays;
  if (projectedCents <= limitCents) {
    return {
      status,
      pct,
      expectedPct,
      isCurrentMonth,
      paceLabel: 'dentro do ritmo do mês',
      daysToExceed: null,
    };
  }
  const daysToExceed = Math.max(
    1,
    Math.ceil((limitCents - spentCents) / dailyRate)
  );
  return {
    status,
    pct,
    expectedPct,
    isCurrentMonth,
    paceLabel:
      daysToExceed === 1
        ? 'no ritmo atual, vai passar amanhã'
        : `no ritmo atual, vai passar em ~${daysToExceed} dias`,
    daysToExceed,
  };
}

export interface BudgetRiskItem {
  budget: Budget;
  spentCents: number;
  pct: number;
  isOver: boolean;
}

/** Estourados primeiro, depois maior % usado; desempate estável. */
export function sortBudgetsByRisk<T extends BudgetRiskItem>(items: T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      if (a.item.isOver !== b.item.isOver) return a.item.isOver ? -1 : 1;
      if (b.item.pct !== a.item.pct) return b.item.pct - a.item.pct;
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

export interface UnbudgetedSpending {
  totalCents: number;
  byCategory: Array<{ category: string; totalCents: number }>;
}

/**
 * Despesas do mês em categorias sem orçamento (mesma regra do gasto
 * por categoria: type expense, cartão incluído, transferência fora).
 */
export function unbudgetedSpending(
  transactions: Transaction[],
  budgets: Budget[],
  monthKey: string
): UnbudgetedSpending {
  const budgeted = new Set(budgets.filter((b) => b.kind !== 'total').map((b) => b.category));
  const totals = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || isBalanceAdjustmentTx(tx)) continue;
    if (!tx.date.startsWith(monthKey)) continue;
    if (budgeted.has(tx.category)) continue;
    totals.set(tx.category, (totals.get(tx.category) ?? 0) + tx.amountCents);
  }
  const byCategory = [...totals.entries()]
    .map(([category, totalCents]) => ({ category, totalCents }))
    .sort((a, b) => b.totalCents - a.totalCents);
  return {
    totalCents: byCategory.reduce((s, c) => s + c.totalCents, 0),
    byCategory,
  };
}

/** Arredonda centavos para um valor "redondo" de aporte. */
export function roundNiceCents(cents: number): number {
  if (cents <= 0) return 0;
  const reais = cents / 100;
  const step = reais >= 1000 ? 50 : reais >= 200 ? 10 : reais >= 50 ? 5 : 1;
  return Math.max(step, Math.round(reais / step) * step) * 100;
}

/**
 * Aportes rápidos sugeridos a partir da meta: frações da meta mensal
 * (25%/50%/100%) ou, sem meta mensal, frações do que falta
 * (1%/2,5%/5%). Limitados ao que falta, sem duplicar.
 */
export function suggestedContributions(goal: Goal, effectiveCurrentCents?: number): number[] {
  const remaining = Math.max(0, goal.targetCents - (effectiveCurrentCents ?? goal.currentCents));
  if (remaining === 0) return [];
  const raw =
    goal.monthlyTargetCents > 0
      ? [0.25, 0.5, 1].map((f) => goal.monthlyTargetCents * f)
      : [0.01, 0.025, 0.05].map((f) => remaining * f);
  const values = raw
    .map((v) => Math.min(remaining, roundNiceCents(v)))
    .filter((v) => v > 0);
  return [...new Set(values)].sort((a, b) => a - b);
}

export interface GoalContribution {
  nextCurrentCents: number;
  /**
   * Delta REALMENTE aplicado (com sinal). Aporte maior que o que
   * falta é limitado ao restante, então appliedCents pode ser menor
   * que o valor pedido — é este delta que o "Desfazer" deve reverter,
   * nunca o valor digitado.
   */
  appliedCents: number;
}

/**
 * Aplica um aporte (positivo) ou sua reversão (negativo) a uma meta.
 * Positivo nunca passa do alvo (nem reduz uma meta já acima dele);
 * negativo nunca deixa o saldo abaixo de zero.
 */
export function applyGoalContribution(
  goal: Pick<Goal, 'currentCents' | 'targetCents'>,
  amountCents: number
): GoalContribution {
  const current = goal.currentCents;
  const nextCurrentCents =
    amountCents > 0
      ? Math.min(Math.max(current, goal.targetCents), current + amountCents)
      : Math.max(0, current + amountCents);
  return { nextCurrentCents, appliedCents: nextCurrentCents - current };
}

export type GoalProjectionStatus =
  | 'achieved'
  | 'overdue'
  | 'late'
  | 'onTrack'
  | 'noPace';

export interface GoalProjection {
  status: GoalProjectionStatus;
  remainingCents: number;
  /** Aporte mensal necessário até a data-alvo (null se atingida). */
  requiredMonthlyCents: number | null;
  /** Meses até atingir no ritmo da meta mensal; null sem ritmo. */
  monthsToReach: number | null;
  /** "março de 2028" no ritmo atual; null sem ritmo/atingida. */
  reachLabel: string | null;
  /** Meses depois (positivo) ou antes (negativo) do alvo. */
  monthsVsTarget: number | null;
  /** De onde veio o ritmo: histórico real ou meta mensal informada. */
  paceSource?: 'history' | 'monthly-target' | null;
  label: string;
}

function parseISODate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
}

function monthYearLabel(date: Date): string {
  return `${MONTH_NAMES_PT[date.getMonth()]} de ${date.getFullYear()}`;
}

/** Diferença em meses (arredondada) de `from` até `to`. */
function monthsBetween(from: Date, to: Date): number {
  const diff =
    (to.getFullYear() - from.getFullYear()) * 12 +
    (to.getMonth() - from.getMonth()) +
    (to.getDate() - from.getDate()) / 30;
  return Math.round(diff);
}

export interface GoalProjectionOptions {
  contributions?: GoalContributionRecord[];
  /** Progresso efetivo (aportes + variação da conta vinculada). */
  effectiveCurrentCents?: number;
}

/**
 * Ritmo real de aportes: soma dos aportes positivos não revertidos
 * dos últimos 90 dias dividida pelos meses do período observado
 * (mínimo 1 mês). Sem histórico suficiente (<2 aportes ou nenhum
 * nos 90 dias) devolve null — projeção não inventa ritmo.
 */
export function goalContributionPaceCents(
  contributions: GoalContributionRecord[] | undefined,
  todayISO: string
): number | null {
  if (!contributions) return null;
  const today = parseISODate(todayISO);
  if (!today) return null;
  const windowStart = new Date(today.getTime() - 90 * 86_400_000);
  const recent = contributions.filter((c) => {
    if (c.reversedAt || c.amountCents <= 0) return false;
    const d = parseISODate(c.date);
    return d !== null && d >= windowStart && d <= today;
  });
  if (recent.length < 2) return null;
  const total = recent.reduce((sum, c) => sum + c.amountCents, 0);
  const first = recent.reduce(
    (min, c) => (c.date < min ? c.date : min),
    recent[0]!.date
  );
  const firstDate = parseISODate(first) ?? today;
  const spanMonths = Math.max(
    1,
    (today.getTime() - firstDate.getTime()) / (30 * 86_400_000)
  );
  return Math.round(total / spanMonths);
}

/**
 * Projeção da meta. O "ritmo atual" é o ritmo real de aportes
 * (histórico de 90 dias) quando existe; senão a meta mensal
 * definida; sem nenhum dos dois, só o necessário é calculado —
 * nenhuma previsão é inventada.
 */
export function goalProjection(
  goal: Goal,
  todayISO: string,
  options: GoalProjectionOptions = {}
): GoalProjection {
  const effectiveCurrent = options.effectiveCurrentCents ?? goal.currentCents;
  const remainingCents = Math.max(0, goal.targetCents - effectiveCurrent);
  const paceCents =
    goalContributionPaceCents(options.contributions, todayISO) ??
    goal.monthlyTargetCents;
  const paceSource =
    goalContributionPaceCents(options.contributions, todayISO) !== null
      ? 'ritmo real de aportes'
      : 'meta mensal';
  const today = parseISODate(todayISO) ?? new Date();
  const target = parseISODate(goal.targetDate);

  if (remainingCents === 0) {
    return {
      status: 'achieved',
      remainingCents,
      requiredMonthlyCents: null,
      monthsToReach: 0,
      reachLabel: null,
      monthsVsTarget: null,
      paceSource: null,
      label: 'Meta atingida!',
    };
  }

  const overdue = target !== null && target.getTime() < today.getTime();
  const monthsLeft = target
    ? Math.max(1, Math.ceil(monthsBetween(today, target)))
    : null;
  const requiredMonthlyCents = overdue
    ? remainingCents
    : monthsLeft
      ? Math.ceil(remainingCents / monthsLeft)
      : null;

  if (paceCents <= 0) {
    return {
      status: overdue ? 'overdue' : 'noPace',
      remainingCents,
      requiredMonthlyCents,
      monthsToReach: null,
      reachLabel: null,
      monthsVsTarget: null,
      paceSource: null,
      label: overdue
        ? 'Meta vencida — defina um novo prazo ou aporte o que falta.'
        : 'Defina uma meta mensal para ver a previsão de atingimento.',
    };
  }

  const monthsToReach = Math.ceil(remainingCents / paceCents);
  const reachDate = addMonths(today, monthsToReach);
  const reachLabel = monthYearLabel(reachDate);
  const monthsVsTarget = target ? monthsBetween(target, reachDate) : null;

  if (overdue) {
    return {
      status: 'overdue',
      remainingCents,
      requiredMonthlyCents,
      monthsToReach,
      reachLabel,
      monthsVsTarget,
      paceSource: paceSource === 'ritmo real de aportes' ? 'history' : 'monthly-target',
      label: `Meta vencida — no ritmo atual você atinge em ${reachLabel}.`,
    };
  }
  if (monthsVsTarget !== null && monthsVsTarget > 0) {
    return {
      status: 'late',
      remainingCents,
      requiredMonthlyCents,
      monthsToReach,
      reachLabel,
      monthsVsTarget,
      paceSource: paceSource === 'ritmo real de aportes' ? 'history' : 'monthly-target',
      label: `No ritmo atual você atinge em ${reachLabel}, ${monthsVsTarget} ${monthsVsTarget === 1 ? 'mês' : 'meses'} depois do alvo.`,
    };
  }
  return {
    status: 'onTrack',
    remainingCents,
    requiredMonthlyCents,
    monthsToReach,
    reachLabel,
    monthsVsTarget,
    paceSource: paceSource === 'ritmo real de aportes' ? 'history' : 'monthly-target',
    label:
      monthsVsTarget !== null && monthsVsTarget < 0
        ? `No ritmo atual você atinge em ${reachLabel}, ${Math.abs(monthsVsTarget)} ${Math.abs(monthsVsTarget) === 1 ? 'mês' : 'meses'} antes do alvo.`
        : `No ritmo atual você atinge em ${reachLabel}, no prazo.`,
  };
}

/* ------------------------------------------------------------------ */
/* Orçamento por vigência, rollover e teto geral                       */
/* ------------------------------------------------------------------ */

/** Sentinela gravado em category para o teto geral (kind 'total'). */
export const TOTAL_BUDGET_CATEGORY = '__total__';

export function isValidMonthKey(month: unknown): month is string {
  return typeof month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function addMonthsToKey(monthKey: string, delta: number): string {
  const [y = 0, m = 1] = monthKey.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function budgetLabel(budget: Pick<Budget, 'category' | 'kind'>): string {
  return budget.kind === 'total' ? 'Teto geral' : budget.category;
}

function budgetKey(budget: Budget): string {
  return budget.kind === 'total' ? TOTAL_BUDGET_CATEGORY : budget.category;
}

/** Gasto do orçamento no mês: categoria, ou todas as despesas (teto). */
export function budgetSpentCents(
  budget: Pick<Budget, 'category' | 'kind'>,
  monthKey: string,
  transactions: Transaction[]
): number {
  return transactions
    .filter(
      (tx) =>
        tx.type === 'expense' &&
        !isBalanceAdjustmentTx(tx) &&
        tx.date.startsWith(monthKey) &&
        (budget.kind === 'total' || tx.category === budget.category)
    )
    .reduce((sum, tx) => sum + tx.amountCents, 0);
}

export interface EffectiveBudget {
  /** Linha vigente (a de maior month <= mês exibido). */
  budget: Budget;
  /** true quando a linha é exatamente do mês exibido. */
  isExactMonth: boolean;
  baseLimitCents: number;
  /** Sobra trazida do mês anterior (só com rollover ligado). */
  rolloverCents: number;
  effectiveLimitCents: number;
  spentCents: number;
}

/**
 * Orçamentos vigentes num mês: por categoria (e teto geral), a linha
 * de maior vigência <= mês. Mudar o limite hoje cria linha do mês
 * corrente — o passado segue com o limite que valia nele. Rollover
 * soma a sobra do mês anterior (recursivo, teto de 24 meses para
 * não andar para sempre em histórico longo).
 */
export function budgetsForMonth(
  budgets: Budget[],
  monthKey: string,
  transactions: Transaction[] = []
): EffectiveBudget[] {
  const byKey = new Map<string, Budget[]>();
  for (const budget of budgets) {
    const key = budgetKey(budget);
    const list = byKey.get(key) ?? [];
    list.push(budget);
    byKey.set(key, list);
  }
  const result: EffectiveBudget[] = [];
  for (const list of byKey.values()) {
    const effective = effectiveBudget(list, monthKey, transactions, 0);
    if (effective) result.push(effective);
  }
  return result;
}

function effectiveBudget(
  list: Budget[],
  monthKey: string,
  transactions: Transaction[],
  depth: number
): EffectiveBudget | null {
  const candidates = list
    .filter((b) => !isValidMonthKey(b.month) || b.month <= monthKey)
    .sort((a, b) => (a.month ?? '').localeCompare(b.month ?? ''));
  const budget = candidates[candidates.length - 1];
  if (!budget) return null;
  let rolloverCents = 0;
  if (budget.rollover && depth < 24) {
    const prevMonth = addMonthsToKey(monthKey, -1);
    const prev = effectiveBudget(list, prevMonth, transactions, depth + 1);
    // Só carrega se o orçamento já existia no mês anterior com
    // vigência própria ou herdada de antes dele (não inventa sobra
    // de um mês em que ele ainda não valia).
    if (prev && (prev.budget.month ?? '') <= prevMonth) {
      rolloverCents = Math.max(
        0,
        prev.effectiveLimitCents - prev.spentCents
      );
    }
  }
  return {
    budget,
    isExactMonth: budget.month === monthKey,
    baseLimitCents: budget.limitCents,
    rolloverCents,
    effectiveLimitCents: budget.limitCents + rolloverCents,
    spentCents: budgetSpentCents(budget, monthKey, transactions),
  };
}

/**
 * "Copiar do mês anterior": linhas novas para o mês destino a partir
 * do vigente no mês anterior, só onde ainda não há linha exata do
 * destino. Devolve os inputs (sem id) para salvar.
 */
export function copyBudgetsFromPreviousMonth(
  budgets: Budget[],
  targetMonth: string
): Array<Omit<Budget, 'id'>> {
  const prevMonth = addMonthsToKey(targetMonth, -1);
  const exactKeys = new Set(
    budgets.filter((b) => b.month === targetMonth).map(budgetKey)
  );
  return budgetsForMonth(budgets, prevMonth)
    .filter(({ budget }) => !exactKeys.has(budgetKey(budget)))
    .map(({ budget }) => ({
      category: budget.category,
      limitCents: budget.limitCents,
      month: targetMonth,
      rollover: budget.rollover,
      kind: budget.kind,
    }));
}

/* ------------------------------------------------------------------ */
/* Meta vinculada a conta                                              */
/* ------------------------------------------------------------------ */

/**
 * Progresso efetivo da meta: aportes só-registro + variação do saldo
 * da conta vinculada desde o vínculo. Aporte que transfere para a
 * vinculada entra pela variação do saldo (não soma em currentCents,
 * sem dupla contagem); rendimento idem. Saldo abaixo da base reduz
 * o progresso, nunca abaixo de zero.
 */
export function goalEffectiveCurrentCents(
  goal: Goal,
  linkedAccountBalanceCents?: number | null
): number {
  if (
    !goal.linkedAccountId ||
    linkedAccountBalanceCents === undefined ||
    linkedAccountBalanceCents === null
  ) {
    return goal.currentCents;
  }
  const delta =
    linkedAccountBalanceCents - (goal.linkedBaselineCents ?? 0);
  return Math.max(0, goal.currentCents + delta);
}
