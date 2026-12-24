import type { CreditCard, Transaction } from '../types/lumen.ts';

/**
 * Ciclo de fatura do cartão (fechamento → vencimento).
 *
 * Antes, `closingDay` era decorativo: a fatura aberta somava tudo que
 * estava pendente com data até hoje, então uma compra feita DEPOIS do
 * fechamento caía na fatura atual em vez da próxima. Agora cada compra
 * pertence ao ciclo da sua data, calculado — sem migração de dados:
 * registros antigos caem no ciclo pela data, naturalmente.
 *
 * Convenções (documentadas e testadas):
 * - Fechamento INCLUSIVO: compra até o dia do fechamento (inclusive)
 *   entra na fatura que fecha nesse dia; no dia seguinte já é a próxima.
 * - Meses curtos com clamp: fechamento 31 fecha 28/29 em fevereiro e
 *   volta a 31 em março (o dia nominal não "gruda" no clamp).
 * - Vencimento: se `dueDay > closingDay`, vence no mês do fechamento
 *   (fecha 5, vence 12); senão, no mês seguinte (fecha 28, vence 5).
 *   Dia igual (fecha 10, vence 10) é mês seguinte. Vencimento também
 *   sofre clamp no mês curto.
 * - Sem closingDay/dueDay válidos (1–31): fallback para o comportamento
 *   antigo (pendentes até a referência), sem quebrar cartão legado.
 *
 * Fatura atual = ciclo em aberto mais antigo com lançamento já ocorrido
 * (data <= referência) e saldo líquido positivo acumulado. Crédito de
 * ciclo anterior abate os seguintes (carry para frente); crédito de
 * ciclo posterior NÃO abate fatura anterior já fechada. Compras de
 * ciclos seguintes (inclusive parcelas futuras) são "próximas faturas".
 * Pagamento baixa só os lançamentos já ocorridos até o ciclo atual —
 * nunca compras do ciclo seguinte.
 */

export interface CardInvoiceCycle {
  /** Primeiro dia do período (dia seguinte ao fechamento anterior). */
  periodStartDate: string;
  /** Dia do fechamento deste ciclo (inclusive). */
  closingDate: string;
  /** Vencimento desta fatura. */
  dueDate: string;
}

export interface CardInvoiceSummary {
  /** Fatura atual pagável (líquido, nunca negativa). */
  openCents: number;
  /** Ciclo da fatura atual; null sem fatura pagável ou no fallback. */
  cycle: CardInvoiceCycle | null;
  /** Próximas faturas: ciclos seguintes + lançamentos futuros. */
  nextCents: number;
  /** Despesas que compõem as próximas faturas. */
  nextCount: number;
  /** Limite comprometido: fatura atual + próximas. */
  committedCents: number;
  /** Lançamentos que o pagamento baixa (já ocorridos, até o ciclo atual). */
  settleTransactionIds: string[];
  /** Líquido do conjunto baixado (pode ser <= 0 com crédito excedente). */
  settleNetCents: number;
  /** Há despesa já ocorrida no conjunto baixado. */
  hasSettleExpense: boolean;
  /** true quando closingDay/dueDay são válidos e o ciclo foi aplicado. */
  isCycleBased: boolean;
}

function isValidDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 31;
}

export function hasValidCardCycleDays(card: {
  closingDay: number;
  dueDay: number;
}): boolean {
  return isValidDay(card.closingDay) && isValidDay(card.dueDay);
}

const pad = (n: number) => String(n).padStart(2, '0');

function iso(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function clampedDate(year: number, month: number, day: number): string {
  return iso(year, month, Math.min(day, lastDayOfMonth(year, month)));
}

function shiftMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function addDays(isoDate: string, days: number): string {
  const [y = 0, m = 1, d = 1] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return iso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function parseISODate(
  value: string
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > lastDayOfMonth(year, month)) {
    return null;
  }
  return { year, month, day };
}

/** Ciclo a partir do mês do fechamento. */
function cycleForClosingMonth(
  closingDay: number,
  dueDay: number,
  year: number,
  month: number
): CardInvoiceCycle {
  const closingDate = clampedDate(year, month, closingDay);
  const prev = shiftMonth(year, month, -1);
  const periodStartDate = addDays(
    clampedDate(prev.year, prev.month, closingDay),
    1
  );
  const dueMonth =
    dueDay > closingDay ? { year, month } : shiftMonth(year, month, 1);
  const dueDate = clampedDate(dueMonth.year, dueMonth.month, dueDay);
  return { periodStartDate, closingDate, dueDate };
}

/**
 * Fatura a que uma compra pertence, pela data dela.
 * Retorna null sem dias válidos ou com data inválida.
 */
export function cardInvoiceCycleForDate(
  closingDay: number,
  dueDay: number,
  dateISO: string
): CardInvoiceCycle | null {
  if (!isValidDay(closingDay) || !isValidDay(dueDay)) return null;
  const parsed = parseISODate(dateISO);
  if (!parsed) return null;
  const closingThisMonth = clampedDate(parsed.year, parsed.month, closingDay);
  if (dateISO <= closingThisMonth) {
    return cycleForClosingMonth(closingDay, dueDay, parsed.year, parsed.month);
  }
  const next = shiftMonth(parsed.year, parsed.month, 1);
  return cycleForClosingMonth(closingDay, dueDay, next.year, next.month);
}

type PendingCardTx = Pick<
  Transaction,
  'id' | 'cardId' | 'status' | 'date' | 'type' | 'amountCents' | 'deletedAt'
>;

function signedCents(tx: PendingCardTx): number {
  return tx.type === 'expense' ? tx.amountCents : -tx.amountCents;
}

/**
 * Cobrança de um ciclo de fatura: quanto vence e em que dia.
 * A soma das cobranças é o `committedCents` do resumo e a cobrança
 * `isCurrent` é exatamente o `openCents` exibido/cobrado — calendário
 * e projeção enumeram daqui, sem recalcular fatura por conta própria.
 */
export interface CardInvoiceCharge {
  /** Ciclo da cobrança; null no cartão legado (sem dias de ciclo). */
  cycle: CardInvoiceCycle | null;
  /** Vencimento; null só no legado sem dueDay válido. */
  dueDate: string | null;
  /** Líquido a pagar neste vencimento (sempre > 0). */
  amountCents: number;
  /** Fatura atual pagável (amountCents == openCents do resumo). */
  isCurrent: boolean;
}

/**
 * Vencimento relevante do cartão legado (sem ciclo): o dueDay deste
 * mês; perto da virada, se ele já passou e o do mês seguinte está a
 * até 3 dias, o relevante já é o seguinte. Mesma regra do aviso de
 * fatura — item do calendário, aviso e projeção concordam na data.
 * Null sem dueDay válido.
 */
export function legacyCardInvoiceDueDate(
  card: { dueDay: number },
  referenceDate: string
): string | null {
  if (!isValidDay(card.dueDay)) return null;
  const parsed = parseISODate(referenceDate);
  if (!parsed) return null;
  const dueThisMonth = clampedDate(parsed.year, parsed.month, card.dueDay);
  if (dueThisMonth >= referenceDate) return dueThisMonth;
  const next = shiftMonth(parsed.year, parsed.month, 1);
  const nextDue = clampedDate(next.year, next.month, card.dueDay);
  const daysToNext =
    (Date.parse(`${nextDue}T00:00:00Z`) -
      Date.parse(`${referenceDate}T00:00:00Z`)) /
    86_400_000;
  return daysToNext <= 3 ? nextDue : dueThisMonth;
}

function fallbackSummary(
  pending: PendingCardTx[],
  referenceDate: string
): CardInvoiceSummary {
  const eligible = pending.filter((tx) => tx.date <= referenceDate);
  const future = pending.filter((tx) => tx.date > referenceDate);
  const settleNetCents = eligible.reduce((sum, tx) => sum + signedCents(tx), 0);
  const openCents = Math.max(0, settleNetCents);
  const nextCents = Math.max(
    0,
    future.reduce((sum, tx) => sum + signedCents(tx), 0)
  );
  return {
    openCents,
    cycle: null,
    nextCents,
    nextCount: future.filter((tx) => tx.type === 'expense').length,
    committedCents: openCents + nextCents,
    settleTransactionIds: eligible.map((tx) => tx.id),
    settleNetCents,
    hasSettleExpense: eligible.some((tx) => tx.type === 'expense'),
    isCycleBased: false,
  };
}

interface CycleBucket {
  cycle: CardInvoiceCycle;
  /** Lançamentos já ocorridos (data <= referência). */
  eligible: PendingCardTx[];
  /** Lançamentos com data futura neste ciclo (parcelas etc.). */
  upcoming: PendingCardTx[];
}

/**
 * Resumo da fatura por ciclo: atual pagável, próximas e comprometido,
 * mais o conjunto exato que o pagamento deve baixar. É a fonte única
 * da UI, dos avisos e do servidor — exibido == cobrado.
 */
function todayISO(): string {
  const now = new Date();
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function computeCardInvoice(
  card: CreditCard,
  transactions: readonly PendingCardTx[],
  referenceDate: string
): { summary: CardInvoiceSummary; charges: CardInvoiceCharge[] } {
  const pending = transactions.filter(
    (tx) =>
      !tx.deletedAt &&
      tx.cardId === card.id &&
      tx.status === 'pending' &&
      (tx.type === 'expense' || tx.type === 'income')
  );

  if (!hasValidCardCycleDays(card)) {
    const summary = fallbackSummary(pending, referenceDate);
    // Legado: uma cobrança só, a fatura atual no vencimento
    // relevante — nunca repetida em todo mês navegado. Lançamento
    // futuro sem ciclo não tem vencimento calculável e fica fora.
    const charges: CardInvoiceCharge[] =
      summary.openCents > 0
        ? [
            {
              cycle: null,
              dueDate: legacyCardInvoiceDueDate(card, referenceDate),
              amountCents: summary.openCents,
              isCurrent: true,
            },
          ]
        : [];
    return { summary, charges };
  }

  const bucketsByClosing = new Map<string, CycleBucket>();
  for (const tx of pending) {
    const cycle = cardInvoiceCycleForDate(card.closingDay, card.dueDay, tx.date);
    if (!cycle) continue;
    let bucket = bucketsByClosing.get(cycle.closingDate);
    if (!bucket) {
      bucket = { cycle, eligible: [], upcoming: [] };
      bucketsByClosing.set(cycle.closingDate, bucket);
    }
    if (tx.date <= referenceDate) bucket.eligible.push(tx);
    else bucket.upcoming.push(tx);
  }
  const buckets = [...bucketsByClosing.values()].sort((a, b) =>
    a.cycle.closingDate < b.cycle.closingDate ? -1 : 1
  );

  // Fatura atual: primeiro ciclo em que o líquido acumulado dos
  // lançamentos já ocorridos fica positivo. Crédito anterior abate;
  // crédito posterior não volta para abater fatura já fechada.
  let cumulativeCents = 0;
  let currentIndex = -1;
  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i] as CycleBucket;
    cumulativeCents += bucket.eligible.reduce(
      (sum, tx) => sum + signedCents(tx),
      0
    );
    if (cumulativeCents > 0) {
      currentIndex = i;
      break;
    }
  }

  // Sem fatura positiva mas com despesa já ocorrida coberta por
  // crédito: o pagamento ainda baixa o conjunto (líquido <= 0 vira
  // crédito excedente no servidor, como antes). Baixa até o último
  // ciclo com despesa já ocorrida; créditos depois dele ficam.
  let settleIndex = currentIndex;
  if (settleIndex < 0) {
    for (let i = buckets.length - 1; i >= 0; i--) {
      if ((buckets[i] as CycleBucket).eligible.some((tx) => tx.type === 'expense')) {
        settleIndex = i;
        break;
      }
    }
  }

  const settleTxs =
    settleIndex >= 0
      ? buckets.slice(0, settleIndex + 1).flatMap((b) => b.eligible)
      : [];
  const settleNetCents = settleTxs.reduce(
    (sum, tx) => sum + signedCents(tx),
    0
  );
  const openCents = currentIndex >= 0 ? cumulativeCents : 0;

  // Próximas: tudo que não é baixado agora — ciclos seguintes e
  // lançamentos futuros de ciclos até o atual. Crédito excedente do
  // conjunto baixado (líquido negativo) abate as próximas, e crédito
  // de um ciclo abate os seguintes (carry só para frente).
  let carryCents = Math.max(0, -settleNetCents);
  let nextCents = 0;
  let nextCount = 0;
  // Cobranças por ciclo: a atual (openCents no vencimento do ciclo
  // atual) + cada ciclo seguinte com o líquido que sobra após o
  // crédito carregado — a mesma conta do nextCents, só que datada.
  // Lançamento futuro de ciclo até o atual (parcela com data futura
  // num ciclo já aberto) vence no vencimento do próprio ciclo.
  const charges: CardInvoiceCharge[] = [];
  if (currentIndex >= 0 && openCents > 0) {
    const cycle = (buckets[currentIndex] as CycleBucket).cycle;
    charges.push({
      cycle,
      dueDate: cycle.dueDate,
      amountCents: openCents,
      isCurrent: true,
    });
  }
  buckets.forEach((bucket, index) => {
    const nextTxs =
      index <= settleIndex
        ? bucket.upcoming
        : [...bucket.eligible, ...bucket.upcoming];
    if (nextTxs.length === 0) return;
    nextCount += nextTxs.filter((tx) => tx.type === 'expense').length;
    const net = nextTxs.reduce((sum, tx) => sum + signedCents(tx), 0);
    const effective = net - carryCents;
    if (effective > 0) {
      nextCents += effective;
      carryCents = 0;
      charges.push({
        cycle: bucket.cycle,
        dueDate: bucket.cycle.dueDate,
        amountCents: effective,
        isCurrent: false,
      });
    } else {
      carryCents = -effective;
    }
  });
  charges.sort((a, b) =>
    (a.dueDate ?? '') < (b.dueDate ?? '') ? -1 : 1
  );

  return {
    summary: {
      openCents,
      cycle:
        currentIndex >= 0 ? (buckets[currentIndex] as CycleBucket).cycle : null,
      nextCents,
      nextCount,
      committedCents: openCents + nextCents,
      settleTransactionIds: settleTxs.map((tx) => tx.id),
      settleNetCents,
      hasSettleExpense: settleTxs.some((tx) => tx.type === 'expense'),
      isCycleBased: true,
    },
    charges,
  };
}

export function getCardInvoiceSummary(
  card: CreditCard,
  transactions: readonly PendingCardTx[],
  referenceDate: string = todayISO()
): CardInvoiceSummary {
  return computeCardInvoice(card, transactions, referenceDate).summary;
}

/**
 * Cobranças datadas de todos os ciclos em aberto (atual + próximas,
 * parcelas futuras inclusas), em ordem de vencimento. Soma =
 * committedCents; a atual = openCents. Calendário e saldo projetado
 * enumeram daqui para a próxima fatura aparecer no mês dela.
 */
export function getCardInvoiceCharges(
  card: CreditCard,
  transactions: readonly PendingCardTx[],
  referenceDate: string = todayISO()
): CardInvoiceCharge[] {
  return computeCardInvoice(card, transactions, referenceDate).charges;
}
