import type { Budget, Goal, Transaction } from '../types/lumen';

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
  const budgeted = new Set(budgets.map((b) => b.category));
  const totals = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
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
export function suggestedContributions(goal: Goal): number[] {
  const remaining = Math.max(0, goal.targetCents - goal.currentCents);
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

/**
 * Projeção da meta. Sem histórico de aportes no modelo, o "ritmo
 * atual" é a meta mensal definida; sem ela, só o necessário é
 * calculado — nenhuma previsão é inventada.
 */
export function goalProjection(goal: Goal, todayISO: string): GoalProjection {
  const remainingCents = Math.max(0, goal.targetCents - goal.currentCents);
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

  if (goal.monthlyTargetCents <= 0) {
    return {
      status: overdue ? 'overdue' : 'noPace',
      remainingCents,
      requiredMonthlyCents,
      monthsToReach: null,
      reachLabel: null,
      monthsVsTarget: null,
      label: overdue
        ? 'Meta vencida — defina um novo prazo ou aporte o que falta.'
        : 'Defina uma meta mensal para ver a previsão de atingimento.',
    };
  }

  const monthsToReach = Math.ceil(remainingCents / goal.monthlyTargetCents);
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
    label:
      monthsVsTarget !== null && monthsVsTarget < 0
        ? `No ritmo atual você atinge em ${reachLabel}, ${Math.abs(monthsVsTarget)} ${Math.abs(monthsVsTarget) === 1 ? 'mês' : 'meses'} antes do alvo.`
        : `No ritmo atual você atinge em ${reachLabel}, no prazo.`,
  };
}
