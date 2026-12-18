import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  SectionId,
  Transaction,
} from '../types/lumen';
import { getCardInvoiceSummary } from './cardInvoiceCycle.ts';
import {
  budgetLabel,
  budgetsForMonth,
  goalEffectiveCurrentCents,
} from './planningInsights.ts';

/**
 * Lembretes (central de avisos) — lógica pura, calculada dos dados
 * existentes, sem banco novo. Todas as comparações de data são por dia
 * civil (YYYY-MM-DD local), nunca por timestamp, para o fuso não
 * deslocar um vencimento.
 */

export type ReminderKind =
  | 'card-due'
  | 'overdue-pending'
  | 'budget-limit'
  | 'goal-overdue';

export interface ReminderPrefs {
  'card-due': boolean;
  'overdue-pending': boolean;
  'budget-limit': boolean;
  'goal-overdue': boolean;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  'card-due': true,
  'overdue-pending': true,
  'budget-limit': true,
  'goal-overdue': true,
};

export interface Reminder {
  id: string;
  kind: ReminderKind;
  severity: 'warning' | 'danger';
  /** Seção para onde o toque no aviso leva. */
  target: SectionId;
  /** Valor principal em centavos (fatura, total vencido, gasto). */
  amountCents: number;
  // card-due
  /** Cartão da fatura: o atalho "Pagar fatura" abre o fluxo dele. */
  cardId?: string;
  cardLabel?: string;
  /** Dias até o vencimento: 0 = hoje, negativo = vencida há X dias. */
  daysUntilDue?: number;
  dueDate?: string; // YYYY-MM-DD
  // overdue-pending
  count?: number;
  /** Título quando há um único lançamento vencido. */
  singleTitle?: string;
  oldestDate?: string; // YYYY-MM-DD
  // budget-limit
  category?: string;
  limitCents?: number;
  /** Percentual inteiro do limite já usado (pode passar de 100). */
  percent?: number;
  // goal-overdue
  goalId?: string;
  goalTitle?: string;
  /** Dias desde a data-alvo (positivo = atrasada há X dias). */
  daysOverdue?: number;
  targetDate?: string;
}

export interface ReminderInput {
  cards: CreditCard[];
  transactions: Transaction[];
  budgets: Budget[];
  goals?: Goal[];
  accounts?: Account[];
  prefs: ReminderPrefs;
  /** Dia de hoje no fuso local, YYYY-MM-DD. */
  today: string;
}

/** Diferença em dias civis entre duas datas YYYY-MM-DD (b - a). */
export function diffDaysISO(a: string, b: string): number {
  // Default NaN: data malformada segue retornando NaN, como com undefined.
  const [ay = NaN, am = NaN, ad = NaN] = a.split('-').map(Number);
  const [by = NaN, bm = NaN, bd = NaN] = b.split('-').map(Number);
  // UTC só como régua de dias civis: sem horário de verão no meio.
  const ms = Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad);
  return Math.round(ms / 86_400_000);
}

/** Data de vencimento no mês dado, com o dia limitado ao fim do mês. */
export function dueDateInMonth(year: number, month: number, dueDay: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(Math.max(1, dueDay), lastDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Aviso de fatura vencendo. O VALOR é sempre o `openCents` de
 * getCardInvoiceSummary com o mesmo `today` das telas e do pagamento
 * — fonte única, sem corte próprio (antes o fallback somava até o
 * fim do mês e o aviso mostrava R$ 1.300 onde o card mostrava
 * R$ 800, e ainda contava lançamento excluído). Só a DATA do aviso
 * muda no fallback sem dias de ciclo válidos: usa o dueDay (se
 * válido) para saber quando avisar, nunca para somar outro valor.
 */
function cardDueReminders(input: ReminderInput): Reminder[] {
  const { cards, transactions, today } = input;
  const [year, month] = today.split('-').map(Number);
  // today é YYYY-MM-DD (getTodayISO); sem ano/mês não há vencimento a calcular
  // (antes geraria dueDate "undefined-...").
  if (year === undefined || month === undefined) return [];
  const reminders: Reminder[] = [];

  for (const card of cards) {
    const cardLabel = `${card.issuer} ${card.name}`.trim();
    const summary = getCardInvoiceSummary(card, transactions, today);
    if (summary.openCents <= 0) continue;

    if (summary.cycle) {
      // Vencimento do ciclo da fatura atual: compra depois do
      // fechamento é da próxima fatura e não infla nem antecipa o aviso.
      const daysUntilDue = diffDaysISO(today, summary.cycle.dueDate);
      if (daysUntilDue > 3) continue;
      reminders.push({
        id: `card-due:${card.id}`,
        kind: 'card-due',
        severity: daysUntilDue <= 0 ? 'danger' : 'warning',
        target: 'accounts',
        amountCents: summary.openCents,
        cardId: card.id,
        cardLabel,
        daysUntilDue,
        dueDate: summary.cycle.dueDate,
      });
      continue;
    }

    // Fallback sem fechamento/vencimento válidos (cartão legado):
    // sem dueDay válido não há quando avisar; com dueDay, avisa na
    // janela de 3 dias ou vencida — sempre com o openCents exibido.
    if (!Number.isInteger(card.dueDay) || card.dueDay < 1 || card.dueDay > 31) {
      continue;
    }
    const dueThisMonth = dueDateInMonth(year, month, card.dueDay);
    const daysThisMonth = diffDaysISO(today, dueThisMonth);
    // Perto da virada, o vencimento relevante já é o do mês seguinte;
    // fora isso, vencida avisa sem limite de idade e a vencer só na
    // janela de 3 dias. O valor é o openCents nos dois casos.
    const nextDue = dueDateInMonth(
      month === 12 ? year + 1 : year,
      month === 12 ? 1 : month + 1,
      card.dueDay
    );
    const dueDate =
      daysThisMonth < 0 && diffDaysISO(today, nextDue) <= 3
        ? nextDue
        : dueThisMonth;
    const daysUntilDue = diffDaysISO(today, dueDate);
    if (daysUntilDue > 3) continue;
    reminders.push({
      id: `card-due:${card.id}`,
      kind: 'card-due',
      severity: daysUntilDue <= 0 ? 'danger' : 'warning',
      target: 'accounts',
      amountCents: summary.openCents,
      cardId: card.id,
      cardLabel,
      daysUntilDue,
      dueDate,
    });
  }
  return reminders;
}

function overduePendingReminder(input: ReminderInput): Reminder[] {
  const { transactions, today } = input;
  // Pendentes de cartão são itens da fatura (inclusive parcelas futuras),
  // não lançamentos vencidos individuais.
  const overdue = transactions.filter(
    (tx) => tx.status === 'pending' && !tx.cardId && tx.date < today
  );
  const firstOverdue = overdue[0];
  if (!firstOverdue) return [];

  const totalCents = overdue.reduce((sum, tx) => sum + tx.amountCents, 0);
  const oldestDate = overdue.reduce(
    (min, tx) => (tx.date < min ? tx.date : min),
    firstOverdue.date
  );
  return [
    {
      id: 'overdue-pending',
      kind: 'overdue-pending',
      severity: 'danger',
      target: 'transactions',
      amountCents: totalCents,
      count: overdue.length,
      singleTitle: overdue.length === 1 ? firstOverdue.title : undefined,
      oldestDate,
    },
  ];
}

function budgetReminders(input: ReminderInput): Reminder[] {
  const { budgets, transactions, today } = input;
  const monthKey = today.slice(0, 7);
  const reminders: Reminder[] = [];

  // Limite vigente no mês corrente (com rollover), não a linha crua:
  // aviso e tela mostram o mesmo número.
  for (const effective of budgetsForMonth(budgets, monthKey, transactions)) {
    const { budget, effectiveLimitCents: limitCents, spentCents } = effective;
    if (limitCents <= 0) continue;
    if (spentCents * 100 < limitCents * 80) continue;
    const percent = Math.round((spentCents * 100) / limitCents);
    reminders.push({
      id: `budget-limit:${budget.id}`,
      kind: 'budget-limit',
      severity: spentCents >= limitCents ? 'danger' : 'warning',
      target: 'budgets',
      amountCents: spentCents,
      category: budgetLabel(budget),
      limitCents,
      percent,
    });
  }
  return reminders;
}

/** Meta vencida e ainda não atingida (progresso efetivo). */
function goalOverdueReminders(input: ReminderInput): Reminder[] {
  const { goals = [], accounts = [], transactions, today } = input;
  const reminders: Reminder[] = [];
  for (const goal of goals) {
    if (!goal.targetDate || goal.targetDate >= today) continue;
    const linked = goal.linkedAccountId
      ? accounts.find((a) => a.id === goal.linkedAccountId)
      : undefined;
    let linkedBalance: number | null = null;
    if (linked) {
      linkedBalance = linked.initialBalanceCents;
      for (const tx of transactions) {
        if (tx.status !== 'paid') continue;
        if (tx.type === 'transfer') {
          if (tx.accountId === linked.id) linkedBalance -= tx.amountCents;
          if (tx.targetAccountId === linked.id) linkedBalance += tx.amountCents;
        } else if (!tx.cardId && tx.accountId === linked.id) {
          linkedBalance +=
            tx.type === 'income' ? tx.amountCents : -tx.amountCents;
        }
      }
    }
    const effective = goalEffectiveCurrentCents(goal, linkedBalance);
    const remaining = goal.targetCents - effective;
    if (remaining <= 0) continue;
    reminders.push({
      id: `goal-overdue:${goal.id}`,
      kind: 'goal-overdue',
      severity: 'danger',
      target: 'budgets',
      amountCents: remaining,
      goalId: goal.id,
      goalTitle: goal.title,
      daysOverdue: diffDaysISO(goal.targetDate, today),
      targetDate: goal.targetDate,
    });
  }
  return reminders;
}

const KIND_ORDER: Record<ReminderKind, number> = {
  'card-due': 0,
  'overdue-pending': 1,
  'goal-overdue': 2,
  'budget-limit': 3,
};

/** Avisos ativos, mais urgentes primeiro (perigo antes de atenção). */
export function buildReminders(input: ReminderInput): Reminder[] {
  const reminders: Reminder[] = [
    ...(input.prefs['card-due'] ? cardDueReminders(input) : []),
    ...(input.prefs['overdue-pending'] ? overduePendingReminder(input) : []),
    ...(input.prefs['budget-limit'] ? budgetReminders(input) : []),
    ...(input.prefs['goal-overdue'] ? goalOverdueReminders(input) : []),
  ];
  return reminders.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'danger' ? -1 : 1;
    if (a.kind !== b.kind) return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    return (a.daysUntilDue ?? 0) - (b.daysUntilDue ?? 0);
  });
}

/* ------------------------------------------------------------------ */
/* Preferências liga/desliga — cache local; a conta é a fonte (preferences) */
/* ------------------------------------------------------------------ */

export function reminderPrefsKey(userId: string): string {
  return `lumen-reminder-prefs:${userId}`;
}

/** Interpreta o JSON salvo; qualquer formato estranho volta ao padrão. */
export function parseReminderPrefs(raw: string | null): ReminderPrefs {
  if (!raw) return { ...DEFAULT_REMINDER_PREFS };
  try {
    const parsed = JSON.parse(raw) as Partial<Record<ReminderKind, unknown>>;
    return {
      'card-due': parsed['card-due'] !== false,
      'overdue-pending': parsed['overdue-pending'] !== false,
      'budget-limit': parsed['budget-limit'] !== false,
      'goal-overdue': parsed['goal-overdue'] !== false,
    };
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export function loadReminderPrefs(userId: string): ReminderPrefs {
  try {
    return parseReminderPrefs(
      window.localStorage.getItem(reminderPrefsKey(userId))
    );
  } catch {
    return { ...DEFAULT_REMINDER_PREFS };
  }
}

export function saveReminderPrefs(userId: string, prefs: ReminderPrefs): void {
  try {
    window.localStorage.setItem(reminderPrefsKey(userId), JSON.stringify(prefs));
  } catch {
    // Armazenamento indisponível (modo privado etc.): a escolha vale
    // só nesta sessão, sem quebrar o app.
  }
}
