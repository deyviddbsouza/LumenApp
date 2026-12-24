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
 * - Atraso NÃO inunda: por fonte, só a ocorrência vencida MAIS
 *   RECENTE é gerada; as anteriores não são inventadas
 *   retroativamente (quem lançou os meses passados à mão já tem os
 *   registros; quem não lançou recebe aviso honesto de quantas
 *   ficaram de fora e lança se valer). A próxima cobrança avança
 *   para o futuro de qualquer forma. Correção do incidente de
 *   2026-12-17: backlog de meses virou 18 "vencidos" de uma vez.
 * - Série recorrente tem UMA raiz geradora: salário lançado à mão
 *   em out/nov/dez com isRecurring nos três é a MESMA série — só a
 *   raiz mais recente gera, e os meses das raízes manuais (e de
 *   ocorrências já geradas por qualquer raiz da série) contam como
 *   ocupados. Sem isso cada raiz gerava os meses seguintes e o
 *   mesmo salário entrava 3x (causa do incidente acima).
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

/** No máximo 1 ocorrência atrasada por fonte por abertura. */
export const MAX_CATCHUP_OCCURRENCES = 1;

/**
 * Faixa de ano sã para datas financeiras do app. Fora dela a data é
 * tratada como inválida na entrada (400) e ignorada pelos
 * planejadores de recorrência: uma assinatura com cobrança em
 * 0001-01-01 (dado legado/corrompido) não pode fazer a geração —
 * nem a sonda de sync — varrer ~24 mil ciclos mensais a cada
 * carregamento. 1900 cobre histórico antigo de verdade; 2100 cobre
 * meta de longo prazo sem aceitar 9999.
 */
export const SANE_YEAR_MIN = 1900;
export const SANE_YEAR_MAX = 2100;

/**
 * Teto de iterações dos planejadores. Os ciclos vencidos são
 * calculados por aritmética (sem loop por ciclo); o único laço
 * restante é a contagem de períodos já existentes, limitada a este
 * teto — acima dele a contagem varre o conjunto de existentes
 * (limitado pelo tamanho dos dados), nunca os ciclos.
 */
export const MAX_PLANNER_ITERATIONS = 600;

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function daysInMonth(year: number, month: number): number {
  // Aritmética pura: Date.UTC mapeia anos 0–99 para 1900–1999 e
  // validaria 0001-02-29 contra o calendário de 1901.
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 31;
}

export function isValidISODateString(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

/** Data ISO real E com ano dentro da faixa sã do app. */
export function isSaneISODateString(value: unknown): value is string {
  if (typeof value !== 'string' || !isValidISODateString(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= SANE_YEAR_MIN && year <= SANE_YEAR_MAX;
}

/** Mês de vigência YYYY-MM com ano dentro da faixa sã. */
export function isSaneMonthKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  return year >= SANE_YEAR_MIN && year <= SANE_YEAR_MAX;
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
  const lastDay = daysInMonth(targetYear, targetMonth);
  const targetDay = Math.min(Math.max(anchorDay, 1), lastDay);
  return `${String(targetYear).padStart(4, '0')}-${pad(targetMonth)}-${pad(targetDay)}`;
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
  /** Mantido por compatibilidade; backlog não capa mais, ele pula. */
  capped: boolean;
  /** Ocorrências antigas puladas (não geradas retroativamente). */
  skippedBacklog: number;
  /** Âncora efetiva usada (billingDay ou dia da data atual). */
  billingDay: number;
}

/**
 * Quantos ciclos inteiros cabem de `startISO` até `todayISO`
 * (inclusive nas duas pontas quando a data ancorada cai em hoje):
 * devolve o índice k da última data vencida
 * (addMonthsAnchored(start, k*months, anchor) <= hoje) ou -1 se a
 * primeira já é futura. Aritmética pura — nenhum loop por ciclo,
 * então data antiga não vira varredura longa.
 */
function lastDueCycleIndex(
  startISO: string,
  todayISO: string,
  months: number,
  anchorDay: number
): number {
  if (startISO > todayISO) return -1;
  const startMonths =
    Number(startISO.slice(0, 4)) * 12 + (Number(startISO.slice(5, 7)) - 1);
  const todayMonths =
    Number(todayISO.slice(0, 4)) * 12 + (Number(todayISO.slice(5, 7)) - 1);
  let k = Math.floor((todayMonths - startMonths) / months);
  // O ciclo 0 é a própria data inicial (a âncora vale dos próximos
  // em diante): cobrança dia 10 com âncora 31 vence dia 10 mesmo.
  const dueAt = (index: number) =>
    index === 0
      ? startISO
      : addMonthsAnchored(startISO, index * months, anchorDay);
  if (k > 0 && dueAt(k) > todayISO) k -= 1;
  return k;
}

/**
 * Conta quantos períodos vencidos ANTERIORES ao mais recente já
 * existem (para o backlog pulado não contar o que já foi lançado).
 * Dois caminhos, ambos limitados: poucos ciclos → sonda direta no
 * conjunto (no máximo MAX_PLANNER_ITERATIONS); muitos ciclos →
 * varre os períodos existentes da fonte (limitado pelos dados).
 * `periodOf` extrai o período (YYYY-MM ou YYYY) de uma data.
 */
function countExistingEarlierPeriods(args: {
  sourceId: string;
  cycle: Subscription['billingCycle'];
  startISO: string;
  months: number;
  anchorDay: number;
  /** Índices de ciclo vencidos anteriores ao mais recente: [fromK, toK). */
  fromK: number;
  toK: number;
  existing: ExistingOccurrences;
}): number {
  const { sourceId, cycle, startISO, months, anchorDay, fromK, toK, existing } =
    args;
  const count = toK - fromK;
  if (count <= 0) return 0;
  const periodOf = (iso: string) =>
    cycle === 'yearly' ? iso.slice(0, 4) : iso.slice(0, 7);
  if (count <= MAX_PLANNER_ITERATIONS) {
    let found = 0;
    for (let k = fromK; k < toK; k += 1) {
      const due =
        k === 0
          ? startISO
          : addMonthsAnchored(startISO, k * months, anchorDay);
      if (
        existing.keys.has(occurrenceKey(sourceId, due)) ||
        existing.periods.has(occurrencePeriodKey(sourceId, cycle, due))
      ) {
        found += 1;
      }
    }
    return found;
  }
  const firstPeriod = periodOf(
    addMonthsAnchored(startISO, fromK * months, anchorDay)
  );
  const lastPeriod = periodOf(
    addMonthsAnchored(startISO, (toK - 1) * months, anchorDay)
  );
  const prefix = `${sourceId}|`;
  let found = 0;
  for (const key of existing.periods) {
    if (!key.startsWith(prefix)) continue;
    const period = key.slice(prefix.length);
    if (period >= firstPeriod && period <= lastPeriod) found += 1;
  }
  return Math.min(found, count);
}

/**
 * Planeja as ocorrências vencidas de uma assinatura ativa: da
 * `nextBillingDate` até hoje (inclusive), ciclo a ciclo. Assinatura
 * pausada/cancelada ou com data inválida/fora da faixa sã não gera
 * nem avança (ano 0001 não loopa nem inventa cobrança).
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
    skippedBacklog: 0,
    billingDay,
  };
  if (sub.status !== 'active') return plan;
  if (!isSaneISODateString(sub.nextBillingDate)) return plan;
  if (!isSaneISODateString(todayISO)) return plan;

  const months = cycleMonths(sub.billingCycle);
  const lastK = lastDueCycleIndex(
    sub.nextBillingDate,
    todayISO,
    months,
    billingDay
  );
  if (lastK < 0) return plan;
  // Só a vencida mais recente nasce; as anteriores são backlog
  // pulado (contado para o aviso honesto), nunca uma enxurrada.
  const latest =
    lastK === 0
      ? sub.nextBillingDate
      : addMonthsAnchored(sub.nextBillingDate, lastK * months, billingDay);
  const latestExists =
    existing.keys.has(occurrenceKey(sub.id, latest)) ||
    existing.periods.has(
      occurrencePeriodKey(sub.id, sub.billingCycle, latest)
    );
  if (!latestExists) plan.occurrenceDates.push(latest);
  plan.skippedBacklog =
    lastK -
    countExistingEarlierPeriods({
      sourceId: sub.id,
      cycle: sub.billingCycle,
      startISO: sub.nextBillingDate,
      months,
      anchorDay: billingDay,
      fromK: 0,
      toK: lastK,
      existing,
    });
  plan.nextBillingDate = addMonthsAnchored(
    sub.nextBillingDate,
    (lastK + 1) * months,
    billingDay
  );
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
    // Data fora da faixa sã (ex.: ano 0001 legado) não é raiz
    // geradora: não gera nem faz a sonda varrer milênios de meses.
    isSaneISODateString(tx.date)
  );
}

export interface RecurringOccurrencePlan {
  occurrenceDates: string[];
  capped: boolean;
  skippedBacklog: number;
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
  const plan: RecurringOccurrencePlan = {
    occurrenceDates: [],
    capped: false,
    skippedBacklog: 0,
  };
  if (!isRecurringRoot(root) || !isSaneISODateString(todayISO)) return plan;
  const anchorDay = Number(root.date.slice(8, 10)) || 1;
  // Vencidas são raiz+1 .. raiz+lastK (a raiz é a primeira, real).
  const lastK = lastDueCycleIndex(root.date, todayISO, 1, anchorDay);
  if (lastK < 1) return plan;
  const latest = addMonthsAnchored(root.date, lastK, anchorDay);
  const latestExists =
    existing.keys.has(occurrenceKey(root.id, latest)) ||
    existing.periods.has(occurrencePeriodKey(root.id, 'monthly', latest));
  if (!latestExists) plan.occurrenceDates.push(latest);
  plan.skippedBacklog =
    lastK -
    1 -
    countExistingEarlierPeriods({
      sourceId: root.id,
      cycle: 'monthly',
      startISO: root.date,
      months: 1,
      anchorDay,
      fromK: 1,
      toK: lastK,
      existing,
    });
  return plan;
}

/**
 * Identidade da série recorrente: mesmo título/tipo/categoria/
 * conta/cartão e mesmo dia âncora. Valor fora de propósito (salário
 * varia); data fora (cada mês é uma raiz manual da mesma série).
 */
export function recurringSeriesKey(tx: Transaction): string {
  const title = tx.title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return [
    title,
    tx.type,
    tx.category,
    tx.accountId,
    tx.targetAccountId ?? '',
    tx.cardId ?? '',
    tx.date.slice(8, 10),
  ].join('|');
}

/**
 * Raízes geradoras: uma por série, a mais recente. As raízes
 * manuais antigas são ocorrências históricas da série, não fontes
 * paralelas — era isso que duplicava o salário 3x.
 */
export function selectRecurringRoots(
  transactions: Transaction[]
): Transaction[] {
  const bySeries = new Map<string, Transaction>();
  for (const tx of transactions) {
    if (!isRecurringRoot(tx)) continue;
    const key = recurringSeriesKey(tx);
    const current = bySeries.get(key);
    if (
      !current ||
      tx.date > current.date ||
      (tx.date === current.date && tx.id > current.id)
    ) {
      bySeries.set(key, tx);
    }
  }
  return [...bySeries.values()];
}

/**
 * Existentes enxergados pela raiz geradora: ocorrências geradas por
 * QUALQUER raiz da série e os meses das raízes manuais contam como
 * ocupados (remapeados para a raiz atual), para o mês já lançado à
 * mão — ou já duplicado pelo bug antigo — não nascer de novo.
 */
export function existingOccurrencesForRoot(
  root: Transaction,
  transactions: Transaction[],
  base: ExistingOccurrences
): ExistingOccurrences {
  const existing: ExistingOccurrences = {
    keys: new Set(base.keys),
    periods: new Set(base.periods),
  };
  const seriesKey = recurringSeriesKey(root);
  const seriesRootIds = new Set(
    transactions
      .filter(
        (tx) => isRecurringRoot(tx) && recurringSeriesKey(tx) === seriesKey
      )
      .map((tx) => tx.id)
  );
  for (const tx of transactions) {
    if (seriesRootIds.has(tx.id)) {
      existing.periods.add(
        occurrencePeriodKey(root.id, 'monthly', tx.date)
      );
    }
    if (
      tx.recurrenceSourceId &&
      seriesRootIds.has(tx.recurrenceSourceId) &&
      tx.recurrenceOccurrenceDate
    ) {
      existing.keys.add(
        occurrenceKey(root.id, tx.recurrenceOccurrenceDate)
      );
      existing.periods.add(
        occurrencePeriodKey(root.id, 'monthly', tx.recurrenceOccurrenceDate)
      );
    }
  }
  return existing;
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

/**
 * Ocorrências futuras (e a vencida ainda não gerada) de uma
 * assinatura, para calendário e saldo projetado enxergarem além da
 * próxima cobrança: mensal cobrando 05/jan também existe em
 * fevereiro. Anti-duplo igual ao da geração: período já ocupado por
 * lançamento gerado não entra de novo (o pendente real já conta).
 * Cobrança vencida sem pendente gerado (geração pausada, conta
 * excluída) aparece uma vez — a mais recente, como no backlog da
 * geração — em vez de sumir. Teto de iterações igual ao planejador.
 */
export function expandSubscriptionOccurrences(
  sub: Subscription,
  transactions: Transaction[],
  todayISO: string,
  horizonEnd: string
): string[] {
  if (sub.status !== 'active') return [];
  if (!isSaneISODateString(sub.nextBillingDate)) return [];
  if (!isSaneISODateString(todayISO) || !isSaneISODateString(horizonEnd)) {
    return [];
  }
  const existing = collectExistingOccurrences(
    transactions,
    new Map([[sub.id, sub.billingCycle]])
  );
  const occupied = (date: string) =>
    existing.keys.has(occurrenceKey(sub.id, date)) ||
    existing.periods.has(
      occurrencePeriodKey(sub.id, sub.billingCycle, date)
    );
  const billingDay =
    sub.billingDay && sub.billingDay >= 1 && sub.billingDay <= 31
      ? sub.billingDay
      : Number(sub.nextBillingDate.slice(8, 10)) || 1;
  const months = cycleMonths(sub.billingCycle);
  const dates: string[] = [];

  let firstFuture = sub.nextBillingDate;
  if (sub.nextBillingDate <= todayISO) {
    const plan = planSubscriptionOccurrences(sub, todayISO, existing);
    // Vencida mais recente ainda não gerada: aparece (vencida).
    for (const date of plan.occurrenceDates) dates.push(date);
    firstFuture = plan.nextBillingDate;
  }
  // Da primeira futura em diante, ciclo a ciclo até o horizonte.
  // O índice é calculado a partir da data inicial para a âncora não
  // grudar no clamp (31 → fev 28 → mar 31).
  const startMonths =
    Number(sub.nextBillingDate.slice(0, 4)) * 12 +
    (Number(sub.nextBillingDate.slice(5, 7)) - 1);
  const firstMonths =
    Number(firstFuture.slice(0, 4)) * 12 +
    (Number(firstFuture.slice(5, 7)) - 1);
  let k = Math.max(0, Math.round((firstMonths - startMonths) / months));
  for (let i = 0; i < MAX_PLANNER_ITERATIONS; i += 1, k += 1) {
    const date =
      k === 0
        ? sub.nextBillingDate
        : addMonthsAnchored(sub.nextBillingDate, k * months, billingDay);
    if (date > horizonEnd) break;
    if (date <= todayISO) continue;
    if (!occupied(date)) dates.push(date);
  }
  return dates.filter((date) => date <= horizonEnd);
}

/**
 * Ocorrências futuras (e a vencida ainda não gerada) da raiz
 * geradora de uma série recorrente, mesma regra anti-duplo da
 * geração: mês ocupado por raiz manual ou ocorrência gerada não
 * entra de novo. A raiz em si é lançamento real e não volta aqui.
 */
export function expandRecurringRootOccurrences(
  root: Transaction,
  transactions: Transaction[],
  todayISO: string,
  horizonEnd: string
): string[] {
  if (!isRecurringRoot(root)) return [];
  if (!isSaneISODateString(todayISO) || !isSaneISODateString(horizonEnd)) {
    return [];
  }
  const base = collectExistingOccurrences(transactions, new Map());
  const existing = existingOccurrencesForRoot(root, transactions, base);
  const occupied = (date: string) =>
    existing.keys.has(occurrenceKey(root.id, date)) ||
    existing.periods.has(occurrencePeriodKey(root.id, 'monthly', date));
  const anchorDay = Number(root.date.slice(8, 10)) || 1;
  const dates: string[] = [];

  // Vencida mais recente ainda não gerada (backlog não inunda: só ela).
  const plan = planRecurringTransactionOccurrences(root, todayISO, existing);
  for (const date of plan.occurrenceDates) dates.push(date);

  const lastDueK = lastDueCycleIndex(root.date, todayISO, 1, anchorDay);
  let k = Math.max(1, lastDueK + 1);
  for (let i = 0; i < MAX_PLANNER_ITERATIONS; i += 1, k += 1) {
    const date = addMonthsAnchored(root.date, k, anchorDay);
    if (date > horizonEnd) break;
    if (date <= todayISO) continue;
    if (!occupied(date)) dates.push(date);
  }
  return dates.filter((date) => date <= horizonEnd);
}
