import type { Subscription, Transaction } from '../types/lumen.ts';

/**
 * Assinaturas e recorrentes geram lançamentos de verdade.
 *
 * Antes, `isRecurring` era só uma flag e `nextBillingDate` nunca
 * avançava: "Renova em 03/10" ficava desatualizado e nenhuma
 * ocorrência entrava em saldo, fatura, planejamento ou avisos.
 * Agora, ao carregar os dados, o servidor gera a ocorrência vencida
 * como lançamento PENDENTE e avança a próxima cobrança ciclo a
 * ciclo até ficar futura.
 *
 * Decisões:
 * - Idempotência por assinatura+ocorrência (e recorrente+ocorrência):
 *   a chave `recurrenceSourceId + recurrenceOccurrenceDate` é única
 *   no banco (migração 012, inclusive sobre soft-deleted) e o id do
 *   lançamento gerado é determinístico. Abrir em dois aparelhos não
 *   duplica; excluir o gerado não regenera a mesma ocorrência.
 * - Atraso: meses pulados geram as ocorrências passadas como
 *   pendentes (sem inventar pagamento), com teto por geração
 *   (MAX_CATCHUP_OCCURRENCES). Se o teto bater, a próxima cobrança
 *   continua no passado e a geração seguinte continua de onde parou.
 * - Dia âncora: cobrança dia 31 gera 28/29 em fevereiro e volta a
 *   31 em março (o clamp não gruda). A âncora da assinatura vive em
 *   `billingDay`; a do lançamento recorrente é o dia da raiz.
 * - `isRecurring` entra no MESMO motor (salário/aluguel mensal):
 *   a raiz é o lançamento marcado sem `recurrenceSourceId`; as
 *   ocorrências geradas nascem pendentes e marcadas, ligadas à raiz.
 *   Desmarcar a raiz para o futuro; editar a raiz afeta as próximas
 *   gerações, não reescreve as já geradas; excluir a raiz não apaga
 *   as geradas. Parcelado não entra (as parcelas já são as linhas).
 * - Pausada/cancelada não gera e a data não avança: ao reativar, as
 *   ocorrências do período pausado são geradas como pendentes
 *   (o usuário exclui as que não valeram) — nada some em silêncio.
 */

export const MAX_CATCHUP_OCCURRENCES = 60;

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidISODateString(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  if (month < 1 || month > 12 || day < 1) return false;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= lastDay;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Soma meses mantendo o dia ÂNCORA (não o dia já clampado da data):
 * addMonthsAnchored('2027-02-28', 1, 31) = '2027-03-31'.
 */
export function addMonthsAnchored(
  isoDate: string,
  months: number,
  anchorDay: number
): string {
  const [yearRaw, monthRaw] = isoDate.split('-');
  const totalMonths = Number(yearRaw) * 12 + (Number(monthRaw) - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const targetDay = Math.min(Math.max(anchorDay, 1), lastDay);
  return `${targetYear}-${pad(targetMonth)}-${pad(targetDay)}`;
}

export function cycleMonths(cycle: Subscription['billingCycle']): number {
  return cycle === 'yearly' ? 12 : 1;
}

/** Chave de idempotência de uma ocorrência. */
export function occurrenceKey(sourceId: string, occurrenceDate: string): string {
  return `${sourceId}|${occurrenceDate}`;
}

/**
 * Período da ocorrência (mês no mensal, ano no anual). Guarda contra
 * duplicar o mesmo período se a data de cobrança for editada depois
 * de a ocorrência daquele período já ter sido gerada.
 */
export function occurrencePeriodKey(
  sourceId: string,
  cycle: Subscription['billingCycle'],
  occurrenceDate: string
): string {
  const period =
    cycle === 'yearly' ? occurrenceDate.slice(0, 4) : occurrenceDate.slice(0, 7);
  return `${sourceId}|${period}`;
}

export interface ExistingOccurrences {
  /** Chaves fonte|data já existentes (visíveis e soft-deleted). */
  keys: Set<string>;
  /** Chaves fonte|período já existentes. */
  periods: Set<string>;
}

export function emptyExistingOccurrences(): ExistingOccurrences {
  return { keys: new Set(), periods: new Set() };
}

export function collectExistingOccurrences(
  transactions: Pick<
    Transaction,
    'recurrenceSourceId' | 'recurrenceOccurrenceDate'
  >[],
  cycleBySource: Map<string, Subscription['billingCycle']>
): ExistingOccurrences {
  const existing = emptyExistingOccurrences();
  for (const tx of transactions) {
    if (!tx.recurrenceSourceId || !tx.recurrenceOccurrenceDate) continue;
    existing.keys.add(
      occurrenceKey(tx.recurrenceSourceId, tx.recurrenceOccurrenceDate)
    );
    existing.periods.add(
      occurrencePeriodKey(
        tx.recurrenceSourceId,
        cycleBySource.get(tx.recurrenceSourceId) ?? 'monthly',
        tx.recurrenceOccurrenceDate
      )
    );
  }
  return existing;
}

export interface SubscriptionOccurrencePlan {
  /** Datas das ocorrências a criar (sem as já existentes). */
  occurrenceDates: string[];
  /** Próxima cobrança após avançar os ciclos vencidos processados. */
  nextBillingDate: string;
  /** True se o teto de recuperação parou antes de ficar futuro. */
  capped: boolean;
  /** Âncora efetiva usada (billingDay ou dia da data atual). */
  billingDay: number;
}

/**
 * Planeja as ocorrências vencidas de uma assinatura ativa: da
 * `nextBillingDate` até hoje (inclusive), ciclo a ciclo. Assinatura
 * pausada/cancelada ou com data inválida não gera nem avança.
 */
export function planSubscriptionOccurrences(
  sub: Subscription,
  todayISO: string,
  existing: ExistingOccurrences
): SubscriptionOccurrencePlan {
  const fallbackDay = Number(sub.nextBillingDate.slice(8, 10)) || 1;
  const billingDay =
    sub.billingDay && sub.billingDay >= 1 && sub.billingDay <= 31
      ? sub.billingDay
      : fallbackDay;
  const plan: SubscriptionOccurrencePlan = {
    occurrenceDates: [],
    nextBillingDate: sub.nextBillingDate,
    capped: false,
    billingDay,
  };
  if (sub.status !== 'active') return plan;
  if (!isValidISODateString(sub.nextBillingDate)) return plan;
  if (!isValidISODateString(todayISO)) return plan;

  const months = cycleMonths(sub.billingCycle);
  let date = sub.nextBillingDate;
  let processed = 0;
  while (date <= todayISO) {
    if (processed >= MAX_CATCHUP_OCCURRENCES) {
      plan.capped = true;
      break;
    }
    if (
      !existing.keys.has(occurrenceKey(sub.id, date)) &&
      !existing.periods.has(
        occurrencePeriodKey(sub.id, sub.billingCycle, date)
      )
    ) {
      plan.occurrenceDates.push(date);
    }
    processed += 1;
    date = addMonthsAnchored(date, months, billingDay);
  }
  plan.nextBillingDate = date;
  return plan;
}

/** Lançamento pendente de uma ocorrência de assinatura. */
export function buildSubscriptionTransaction(
  sub: Subscription,
  occurrenceDate: string,
  id: string
): Transaction {
  return {
    id,
    title: sub.name,
    amountCents: sub.amountCents,
    type: 'expense',
    category: sub.category,
    accountId: sub.accountId ?? '',
    cardId: sub.cardId,
    date: occurrenceDate,
    status: 'pending',
    isRecurring: true,
    recurrenceSourceId: sub.id,
    recurrenceOccurrenceDate: occurrenceDate,
    notes: `Assinatura: ${sub.name}`,
  };
}

/** Raiz recorrente: marcada, sem fonte, e não parcelada. */
export function isRecurringRoot(tx: Transaction): boolean {
  return (
    Boolean(tx.isRecurring) &&
    !tx.recurrenceSourceId &&
    !(tx.installmentTotal && tx.installmentTotal > 1) &&
    isValidISODateString(tx.date)
  );
}

export interface RecurringOccurrencePlan {
  occurrenceDates: string[];
  capped: boolean;
}

/**
 * Ocorrências mensais vencidas de um lançamento recorrente: da raiz
 * + 1 mês até hoje (inclusive), com o dia da raiz como âncora. A
 * raiz em si já é a primeira ocorrência (lançamento real do usuário).
 */
export function planRecurringTransactionOccurrences(
  root: Transaction,
  todayISO: string,
  existing: ExistingOccurrences
): RecurringOccurrencePlan {
  const plan: RecurringOccurrencePlan = { occurrenceDates: [], capped: false };
  if (!isRecurringRoot(root) || !isValidISODateString(todayISO)) return plan;
  const anchorDay = Number(root.date.slice(8, 10)) || 1;
  // O teto conta só ocorrências NOVAS: sem cursor gravado, contar as
  // já existentes travaria a recuperação de uma raiz antiga para
  // sempre nas primeiras 60 (todas já geradas).
  for (let k = 1; ; k += 1) {
    const date = addMonthsAnchored(root.date, k, anchorDay);
    if (date > todayISO) break;
    if (
      existing.keys.has(occurrenceKey(root.id, date)) ||
      existing.periods.has(occurrencePeriodKey(root.id, 'monthly', date))
    ) {
      continue;
    }
    if (plan.occurrenceDates.length >= MAX_CATCHUP_OCCURRENCES) {
      plan.capped = true;
      break;
    }
    plan.occurrenceDates.push(date);
  }
  return plan;
}

/** Lançamento pendente de uma ocorrência de recorrente mensal. */
export function buildRecurringTransaction(
  root: Transaction,
  occurrenceDate: string,
  id: string
): Transaction {
  return {
    id,
    title: root.title,
    amountCents: root.amountCents,
    type: root.type,
    category: root.category,
    accountId: root.accountId,
    targetAccountId: root.targetAccountId,
    cardId: root.cardId,
    date: occurrenceDate,
    status: 'pending',
    isRecurring: true,
    recurrenceSourceId: root.id,
    recurrenceOccurrenceDate: occurrenceDate,
    notes: root.notes,
  };
}
