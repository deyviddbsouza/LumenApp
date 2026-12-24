import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  SectionId,
  Subscription,
  Transaction,
} from '../types/lumen';
import { addDaysISO } from './formatters.ts';
import {
  cardInvoiceCycleForDate,
  getCardInvoiceCharges,
  getCardInvoiceSummary,
  legacyCardInvoiceDueDate,
} from './cardInvoiceCycle.ts';
import {
  expandRecurringRootOccurrences,
  expandSubscriptionOccurrences,
  selectRecurringRoots,
} from './recurringOccurrences.ts';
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
  | 'goal-overdue'
  | 'subscription-renewal'
  | 'negative-projected-balance'
  | 'card-limit';

export interface ReminderPrefs {
  'card-due': boolean;
  'overdue-pending': boolean;
  'budget-limit': boolean;
  'goal-overdue': boolean;
  'subscription-renewal': boolean;
  'negative-projected-balance': boolean;
  'card-limit': boolean;
}

export const DEFAULT_REMINDER_PREFS: ReminderPrefs = {
  'card-due': true,
  'overdue-pending': true,
  'budget-limit': true,
  'goal-overdue': true,
  'subscription-renewal': true,
  'negative-projected-balance': true,
  'card-limit': true,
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
  // subscription-renewal (agrupado: count/total/próxima data)
  subscriptionNames?: string[];
  // negative-projected-balance
  projectedDate?: string;
  // card-limit: amountCents = comprometido, limitCents/percent como orçamento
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
  subscriptions?: Subscription[];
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
    // Vencimento relevante do legado (fonte única em
    // cardInvoiceCycle): perto da virada já é o do mês seguinte;
    // fora isso, vencida avisa sem limite de idade e a vencer só na
    // janela de 3 dias. O valor é o openCents nos dois casos.
    const dueDate = legacyCardInvoiceDueDate(card, today);
    if (!dueDate) continue;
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


/**
 * Assinatura a renovar: cobrança nos próximos 3 dias (hoje incluso).
 * Agrupado num aviso só (sem spam): total, quantidade e a próxima
 * data. Cobrança vencida já virou lançamento pendente gerado, então
 * não entra aqui (seria duplicar o aviso de pendente).
 */
function subscriptionRenewalReminder(input: ReminderInput): Reminder[] {
  const { subscriptions = [], today } = input;
  const soon = subscriptions
    .filter((sub) => {
      if (sub.status !== 'active') return false;
      const days = diffDaysISO(today, sub.nextBillingDate);
      return days >= 0 && days <= 3;
    })
    .sort((a, b) => a.nextBillingDate.localeCompare(b.nextBillingDate));
  const first = soon[0];
  if (!first) return [];
  return [
    {
      id: 'subscription-renewal',
      kind: 'subscription-renewal',
      severity: 'warning',
      target: 'accounts',
      amountCents: soon.reduce((sum, sub) => sum + sub.amountCents, 0),
      count: soon.length,
      singleTitle: soon.length === 1 ? first.name : undefined,
      subscriptionNames: soon.map((sub) => sub.name),
      dueDate: first.nextBillingDate,
      daysUntilDue: diffDaysISO(today, first.nextBillingDate),
    },
  ];
}

/**
 * Simulação de saldo projetado — FONTE ÚNICA do lembrete de saldo
 * negativo e do Calendário financeiro. Honesta, só com o que já
 * existe: saldo atual das contas (pagos) + pendentes fora do cartão
 * na data deles (vencido = hoje; órfão sem conta não debita) +
 * cobranças de TODOS os ciclos de fatura em aberto no vencimento de
 * cada um (atual = openCents, próximas/parcelas futuras datadas pela
 * fonte única) + ocorrências de assinatura e de recorrente ainda
 * não geradas até o horizonte (em conta na data da cobrança; no
 * cartão no vencimento do ciclo dela), nunca em dobro com o
 * pendente já gerado. Transferência entre contas próprias é neutra
 * no total. Sem inventar receita/gasto futuro além disso.
 */
export interface ProjectedBalanceDay {
  date: string;
  deltaCents: number;
  balanceCents: number;
}

export interface ProjectedBalanceSimulation {
  startingBalanceCents: number;
  /** Só os dias com evento, em ordem, com o saldo após o dia. */
  eventDays: ProjectedBalanceDay[];
  worstCents: number;
  worstDate: string;
}

export function simulateProjectedBalance(input: {
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  subscriptions?: Subscription[];
  today: string;
  horizonEnd: string;
}): ProjectedBalanceSimulation {
  const { accounts, cards, transactions, subscriptions = [], today, horizonEnd } = input;
  const events = new Map<string, number>();
  const addEvent = (date: string, deltaCents: number) => {
    const day = date < today ? today : date;
    if (day > horizonEnd) return;
    events.set(day, (events.get(day) ?? 0) + deltaCents);
  };

  const accountIds = new Set(accounts.map((a) => a.id));
  let balance = accounts.reduce((sum, acc) => sum + acc.initialBalanceCents, 0);
  for (const tx of transactions) {
    if (tx.status === 'paid') {
      if (tx.type === 'transfer') {
        if (accountIds.has(tx.accountId)) balance -= tx.amountCents;
        if (tx.targetAccountId && accountIds.has(tx.targetAccountId)) {
          balance += tx.amountCents;
        }
      } else if (!tx.cardId && accountIds.has(tx.accountId)) {
        balance += tx.type === 'income' ? tx.amountCents : -tx.amountCents;
      }
    } else if (
      !tx.cardId &&
      tx.type !== 'transfer' &&
      // Pendência órfã (conta inexistente/excluída) não debita a
      // projeção — igual ao ramo pago, que já conferia a conta.
      accountIds.has(tx.accountId)
    ) {
      addEvent(tx.date, tx.type === 'income' ? tx.amountCents : -tx.amountCents);
    }
  }
  // Faturas: cada ciclo em aberto debita no próprio vencimento —
  // atual, próximas e parcelas futuras (antes só a atual entrava e
  // o mês da próxima fatura parecia livre). Vencida debita hoje.
  for (const card of cards) {
    for (const charge of getCardInvoiceCharges(card, transactions, today)) {
      addEvent(charge.dueDate ?? today, -charge.amountCents);
    }
  }
  // Vencimento em que uma cobrança futura no cartão cai: ciclo dela
  // (legado: próximo dueDay a partir da cobrança).
  const cardChargeDueDate = (card: CreditCard, occurrenceDate: string) => {
    const cycle = cardInvoiceCycleForDate(
      card.closingDay,
      card.dueDay,
      occurrenceDate
    );
    if (cycle) return cycle.dueDate;
    if (!Number.isInteger(card.dueDay) || card.dueDay < 1 || card.dueDay > 31) {
      return occurrenceDate;
    }
    const [y = 0, m = 1] = occurrenceDate.split('-').map(Number);
    const due = dueDateInMonth(y, m, card.dueDay);
    return due >= occurrenceDate
      ? due
      : dueDateInMonth(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, card.dueDay);
  };
  // Assinaturas: ocorrências ainda não geradas até o horizonte
  // (expansão anti-duplo compartilhada com o calendário). Em conta
  // debita na cobrança; no cartão, no vencimento do ciclo dela —
  // antes assinatura no cartão não entrava na projeção.
  for (const sub of subscriptions) {
    if (sub.status !== 'active') continue;
    const card = sub.cardId
      ? cards.find((c) => c.id === sub.cardId)
      : undefined;
    if (sub.cardId && !card) continue;
    if (!sub.cardId && (!sub.accountId || !accountIds.has(sub.accountId))) {
      continue;
    }
    for (const date of expandSubscriptionOccurrences(
      sub,
      transactions,
      today,
      horizonEnd
    )) {
      addEvent(
        card ? cardChargeDueDate(card, date) : date,
        -sub.amountCents
      );
    }
  }
  // Recorrentes: ocorrências futuras da raiz geradora de cada série
  // (salário/aluguel do mês que vem existem na projeção mesmo antes
  // de a geração criar o pendente). No cartão, via ciclo da fatura.
  for (const root of selectRecurringRoots(transactions)) {
    if (root.type === 'transfer') continue;
    const card = root.cardId
      ? cards.find((c) => c.id === root.cardId)
      : undefined;
    if (root.cardId && !card) continue;
    if (!root.cardId && !accountIds.has(root.accountId)) continue;
    const delta =
      root.type === 'income' ? root.amountCents : -root.amountCents;
    for (const date of expandRecurringRootOccurrences(
      root,
      transactions,
      today,
      horizonEnd
    )) {
      addEvent(card ? cardChargeDueDate(card, date) : date, delta);
    }
  }

  const eventDays: ProjectedBalanceDay[] = [];
  let worstCents = balance;
  let worstDate = today;
  let running = balance;
  for (const day of [...events.keys()].sort()) {
    const deltaCents = events.get(day) ?? 0;
    running += deltaCents;
    eventDays.push({ date: day, deltaCents, balanceCents: running });
    if (running < worstCents) {
      worstCents = running;
      worstDate = day;
    }
  }
  return { startingBalanceCents: balance, eventDays, worstCents, worstDate };
}

/** Saldo projetado num dia (>= hoje) a partir da simulação. */
export function projectedBalanceOn(
  simulation: ProjectedBalanceSimulation,
  date: string
): number {
  let balance = simulation.startingBalanceCents;
  for (const day of simulation.eventDays) {
    if (day.date > date) break;
    balance = day.balanceCents;
  }
  return balance;
}

/**
 * Saldo projetado negativo nos próximos 30 dias (avisa o pior dia).
 * Mesma simulação do Calendário financeiro — ver acima.
 */
function negativeProjectedBalanceReminder(
  input: ReminderInput
): Reminder[] {
  const { accounts = [], cards, transactions, subscriptions = [], today } = input;
  if (accounts.length === 0) return [];
  const simulation = simulateProjectedBalance({
    accounts,
    cards,
    transactions,
    subscriptions,
    today,
    horizonEnd: addDaysISO(today, 30),
  });
  if (simulation.worstCents >= 0) return [];
  return [
    {
      id: 'negative-projected-balance',
      kind: 'negative-projected-balance',
      severity: 'danger',
      target: 'overview',
      amountCents: simulation.worstCents,
      projectedDate: simulation.worstDate,
      daysUntilDue: diffDaysISO(today, simulation.worstDate),
    },
  ];
}

/**
 * Fatura próxima do limite: comprometido (fatura atual + próximas,
 * fonte única do ciclo) a partir de 80% do limite; 100%+ é perigo.
 * Limiar igual ao do orçamento, para a leitura ser consistente.
 */
function cardLimitReminders(input: ReminderInput): Reminder[] {
  const { cards, transactions, today } = input;
  const reminders: Reminder[] = [];
  for (const card of cards) {
    if (card.limitCents <= 0) continue;
    const summary = getCardInvoiceSummary(card, transactions, today);
    if (summary.committedCents * 100 < card.limitCents * 80) continue;
    reminders.push({
      id: `card-limit:${card.id}`,
      kind: 'card-limit',
      severity:
        summary.committedCents >= card.limitCents ? 'danger' : 'warning',
      target: 'accounts',
      amountCents: summary.committedCents,
      cardId: card.id,
      cardLabel: `${card.issuer} ${card.name}`.trim(),
      limitCents: card.limitCents,
      percent: Math.round(
        (summary.committedCents * 100) / card.limitCents
      ),
    });
  }
  return reminders;
}

const KIND_ORDER: Record<ReminderKind, number> = {
  'negative-projected-balance': 0,
  'card-due': 1,
  'overdue-pending': 2,
  'goal-overdue': 3,
  'card-limit': 4,
  'subscription-renewal': 5,
  'budget-limit': 6,
};

/** Avisos ativos, mais urgentes primeiro (perigo antes de atenção). */
export function buildReminders(input: ReminderInput): Reminder[] {
  const reminders: Reminder[] = [
    ...(input.prefs['card-due'] ? cardDueReminders(input) : []),
    ...(input.prefs['overdue-pending'] ? overduePendingReminder(input) : []),
    ...(input.prefs['budget-limit'] ? budgetReminders(input) : []),
    ...(input.prefs['goal-overdue'] ? goalOverdueReminders(input) : []),
    ...(input.prefs['subscription-renewal']
      ? subscriptionRenewalReminder(input)
      : []),
    ...(input.prefs['negative-projected-balance']
      ? negativeProjectedBalanceReminder(input)
      : []),
    ...(input.prefs['card-limit'] ? cardLimitReminders(input) : []),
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
      'subscription-renewal': parsed['subscription-renewal'] !== false,
      'negative-projected-balance':
        parsed['negative-projected-balance'] !== false,
      'card-limit': parsed['card-limit'] !== false,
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
