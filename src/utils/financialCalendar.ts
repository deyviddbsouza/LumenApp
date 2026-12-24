import type {
  Account,
  CreditCard,
  Subscription,
  Transaction,
} from '../types/lumen';
import { getCardInvoiceSummary } from './cardInvoiceCycle.ts';
import { addDaysISO } from './formatters.ts';
import {
  dueDateInMonth,
  projectedBalanceOn,
  simulateProjectedBalance,
} from './reminders.ts';

/**
 * Calendário financeiro do mês — lógica pura.
 *
 * Mostra VENCIMENTOS (pendências, fatura atual no vencimento,
 * assinatura a renovar) e o saldo projetado de cada dia a partir de
 * hoje, reaproveitando a simulação única do lembrete de saldo
 * projetado negativo (simulateProjectedBalance). Não é a projeção
 * de fluxo removida: nada de receita/gasto inventado, e assinatura
 * nunca conta em dobro com o pendente já gerado (cobrança de
 * hoje/antes já virou pendente; no cartão, entra via fatura).
 */

export type CalendarItemKind =
  | 'pending-income'
  | 'pending-expense'
  | 'pending-transfer'
  | 'card-invoice'
  | 'subscription';

export interface CalendarItem {
  id: string;
  kind: CalendarItemKind;
  date: string;
  title: string;
  /** Assinado: entrada positiva, saída negativa, transferência 0. */
  amountCents: number;
  detail: string;
  overdue: boolean;
}

export interface CalendarDay {
  date: string;
  dayOfMonth: number;
  inMonth: boolean;
  isToday: boolean;
  items: CalendarItem[];
  /** Saldo projetado ao fim do dia; null em dia passado/sem conta. */
  projectedBalanceCents: number | null;
}

export interface FinancialCalendar {
  monthKey: string;
  /** Grade completa (semanas de domingo a sábado). */
  days: CalendarDay[];
  /** Pendências vencidas antes de hoje (aparecem no detalhe de hoje). */
  overdueItems: CalendarItem[];
  totals: {
    receivableCents: number;
    payableCents: number;
    invoiceCents: number;
    subscriptionCents: number;
  };
  hasAccounts: boolean;
}

export interface FinancialCalendarInput {
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  subscriptions: Subscription[];
  /** YYYY-MM */
  monthKey: string;
  /** YYYY-MM-DD local */
  today: string;
}

function monthBounds(monthKey: string): { first: string; last: string } {
  const [year = 1970, month = 1] = monthKey.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return {
    first: `${year}-${mm}-01`,
    last: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function buildFinancialCalendar(
  input: FinancialCalendarInput
): FinancialCalendar {
  const { accounts, cards, transactions, subscriptions, monthKey, today } =
    input;
  const { first, last } = monthBounds(monthKey);
  const [year = 1970, month = 1] = monthKey.split('-').map(Number);

  const itemsByDate = new Map<string, CalendarItem[]>();
  const addItem = (item: CalendarItem) => {
    const list = itemsByDate.get(item.date) ?? [];
    list.push(item);
    itemsByDate.set(item.date, list);
  };

  const overdueItems: CalendarItem[] = [];
  const totals = {
    receivableCents: 0,
    payableCents: 0,
    invoiceCents: 0,
    subscriptionCents: 0,
  };

  // Pendências fora do cartão (compra de cartão é item da fatura,
  // não vencimento individual — igual aos lembretes).
  for (const tx of transactions) {
    if (tx.status !== 'pending' || tx.cardId) continue;
    const kind: CalendarItemKind =
      tx.type === 'income'
        ? 'pending-income'
        : tx.type === 'transfer'
          ? 'pending-transfer'
          : 'pending-expense';
    const item: CalendarItem = {
      id: `tx:${tx.id}`,
      kind,
      date: tx.date,
      title: tx.title,
      amountCents:
        tx.type === 'income'
          ? tx.amountCents
          : tx.type === 'transfer'
            ? 0
            : -tx.amountCents,
      detail:
        tx.type === 'income'
          ? 'A receber'
          : tx.type === 'transfer'
            ? 'Transferência pendente'
            : 'A pagar',
      overdue: tx.date < today,
    };
    if (item.overdue) overdueItems.push(item);
    if (tx.date >= first && tx.date <= last) {
      addItem(item);
      if (tx.type === 'income') totals.receivableCents += tx.amountCents;
      else if (tx.type === 'expense') totals.payableCents += tx.amountCents;
    }
  }

  // Fatura atual de cada cartão no vencimento, valor openCents da
  // fonte única (mesmo número das telas, do aviso e do pagamento).
  for (const card of cards) {
    const summary = getCardInvoiceSummary(card, transactions, today);
    if (summary.openCents <= 0) continue;
    const dueDate =
      summary.cycle?.dueDate ??
      (Number.isInteger(card.dueDay) && card.dueDay >= 1 && card.dueDay <= 31
        ? dueDateInMonth(year, month, card.dueDay)
        : null);
    if (!dueDate || dueDate < first || dueDate > last) continue;
    addItem({
      id: `invoice:${card.id}`,
      kind: 'card-invoice',
      date: dueDate,
      title: `Fatura ${card.issuer} ${card.name}`.trim(),
      amountCents: -summary.openCents,
      detail: 'Vencimento da fatura',
      overdue: dueDate < today,
    });
    totals.invoiceCents += summary.openCents;
  }

  // Assinatura a renovar: só cobrança futura (hoje/antes já gerou
  // pendente, que aparece acima — sem contar em dobro).
  for (const sub of subscriptions) {
    if (sub.status !== 'active') continue;
    if (sub.nextBillingDate <= today) continue;
    if (sub.nextBillingDate < first || sub.nextBillingDate > last) continue;
    addItem({
      id: `sub:${sub.id}`,
      kind: 'subscription',
      date: sub.nextBillingDate,
      title: sub.name,
      amountCents: -sub.amountCents,
      detail: sub.cardId
        ? 'Assinatura no cartão (entra na fatura)'
        : 'Assinatura a renovar',
      overdue: false,
    });
    totals.subscriptionCents += sub.amountCents;
  }

  // Saldo projetado: mesma simulação do lembrete, horizonte até o
  // fim do mês exibido (ou 30 dias, o que for maior).
  const horizon30 = addDaysISO(today, 30);
  const simulation =
    accounts.length > 0
      ? simulateProjectedBalance({
          accounts,
          cards,
          transactions,
          subscriptions,
          today,
          horizonEnd: last > horizon30 ? last : horizon30,
        })
      : null;

  // Grade: domingo da semana do dia 1 até sábado da semana do fim.
  const firstWeekday = new Date(`${first}T00:00:00Z`).getUTCDay();
  const gridStart = addDaysISO(first, -firstWeekday);
  const lastWeekday = new Date(`${last}T00:00:00Z`).getUTCDay();
  const gridEnd = addDaysISO(last, 6 - lastWeekday);

  const days: CalendarDay[] = [];
  for (let date = gridStart; date <= gridEnd; date = addDaysISO(date, 1)) {
    days.push({
      date,
      dayOfMonth: Number(date.slice(8, 10)),
      inMonth: date >= first && date <= last,
      isToday: date === today,
      items: (itemsByDate.get(date) ?? []).sort(
        (a, b) => a.amountCents - b.amountCents
      ),
      projectedBalanceCents:
        simulation && date >= today
          ? projectedBalanceOn(simulation, date)
          : null,
    });
  }

  overdueItems.sort((a, b) => a.date.localeCompare(b.date));
  return {
    monthKey,
    days,
    overdueItems,
    totals,
    hasAccounts: accounts.length > 0,
  };
}
