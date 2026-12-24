import type {
  Account,
  CreditCard,
  Subscription,
  Transaction,
} from '../types/lumen';
import { getCardInvoiceCharges } from './cardInvoiceCycle.ts';
import { addDaysISO } from './formatters.ts';
import {
  expandRecurringRootOccurrences,
  expandSubscriptionOccurrences,
  selectRecurringRoots,
} from './recurringOccurrences.ts';
import {
  projectedBalanceOn,
  simulateProjectedBalance,
} from './reminders.ts';

/**
 * Calendário financeiro do mês — lógica pura.
 *
 * Mostra VENCIMENTOS (pendências, cobranças de todos os ciclos de
 * fatura em aberto, ocorrências de assinatura/recorrente ainda não
 * geradas) e o saldo projetado de cada dia a partir de hoje,
 * reaproveitando a simulação única do lembrete de saldo projetado
 * negativo (simulateProjectedBalance). Não é a projeção de fluxo
 * removida: nada de receita/gasto inventado, e assinatura/recorrente
 * nunca conta em dobro com o pendente já gerado (período ocupado
 * pela geração não entra na expansão).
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
  /**
   * Vencidos antes de hoje (pendências, fatura, assinatura e
   * recorrente não gerados) — faixa própria na tela, independente
   * do mês exibido.
   */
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

  const itemsByDate = new Map<string, CalendarItem[]>();
  const overdueItems: CalendarItem[] = [];
  const totals = {
    receivableCents: 0,
    payableCents: 0,
    invoiceCents: 0,
    subscriptionCents: 0,
  };
  const addItem = (item: CalendarItem) => {
    if (item.overdue) overdueItems.push(item);
    if (item.date < first || item.date > last) return;
    const list = itemsByDate.get(item.date) ?? [];
    list.push(item);
    itemsByDate.set(item.date, list);
  };

  // Pendências fora do cartão (compra de cartão é item da fatura,
  // não vencimento individual — igual aos lembretes). Split vira um
  // item só, com a soma das partes.
  const splitGroups = new Map<
    string,
    { item: CalendarItem; parts: number; baseDetail: string }
  >();
  for (const tx of transactions) {
    if (tx.status !== 'pending' || tx.cardId) continue;
    const kind: CalendarItemKind =
      tx.type === 'income'
        ? 'pending-income'
        : tx.type === 'transfer'
          ? 'pending-transfer'
          : 'pending-expense';
    const signed =
      tx.type === 'income'
        ? tx.amountCents
        : tx.type === 'transfer'
          ? 0
          : -tx.amountCents;
    const baseDetail =
      tx.type === 'income'
        ? 'A receber'
        : tx.type === 'transfer'
          ? 'Transferência pendente'
          : 'A pagar';
    if (tx.date >= first && tx.date <= last) {
      if (tx.type === 'income') totals.receivableCents += tx.amountCents;
      else if (tx.type === 'expense') totals.payableCents += tx.amountCents;
    }
    if (tx.splitGroupId) {
      const group = splitGroups.get(tx.splitGroupId);
      if (group) {
        group.item.amountCents += signed;
        group.parts += 1;
        continue;
      }
      const item: CalendarItem = {
        id: `split:${tx.splitGroupId}`,
        kind,
        date: tx.date,
        title: tx.title,
        amountCents: signed,
        detail: baseDetail,
        overdue: tx.date < today,
      };
      splitGroups.set(tx.splitGroupId, { item, parts: 1, baseDetail });
      continue;
    }
    addItem({
      id: `tx:${tx.id}`,
      kind,
      date: tx.date,
      title: tx.title,
      amountCents: signed,
      detail: baseDetail,
      overdue: tx.date < today,
    });
  }
  for (const group of splitGroups.values()) {
    if (group.parts > 1) {
      group.item.detail = `${group.baseDetail} · dividido em ${group.parts} categorias`;
    }
    addItem(group.item);
  }

  // Cobranças de todos os ciclos de fatura em aberto, datadas pela
  // fonte única: atual (openCents), próximas e parcelas futuras no
  // mês do vencimento de cada uma; vencida entra nos vencidos mesmo
  // fora do mês exibido. Legado: uma cobrança no vencimento
  // relevante, sem repetir em todo mês navegado.
  for (const card of cards) {
    const byDueDate = new Map<
      string,
      { amountCents: number; isCurrent: boolean }
    >();
    for (const charge of getCardInvoiceCharges(card, transactions, today)) {
      if (!charge.dueDate) continue;
      const entry = byDueDate.get(charge.dueDate) ?? {
        amountCents: 0,
        isCurrent: false,
      };
      entry.amountCents += charge.amountCents;
      entry.isCurrent = entry.isCurrent || charge.isCurrent;
      byDueDate.set(charge.dueDate, entry);
    }
    for (const [dueDate, entry] of byDueDate) {
      if (dueDate >= first && dueDate <= last) {
        totals.invoiceCents += entry.amountCents;
      }
      addItem({
        id: `invoice:${card.id}:${dueDate}`,
        kind: 'card-invoice',
        date: dueDate,
        title: `Fatura ${card.issuer} ${card.name}`.trim(),
        amountCents: -entry.amountCents,
        detail: entry.isCurrent
          ? 'Vencimento da fatura'
          : 'Próxima fatura',
        overdue: dueDate < today,
      });
    }
  }

  // Assinaturas: ocorrências ainda não geradas até o fim do mês
  // exibido (mensal/anual com âncora), sem contar em dobro com o
  // pendente gerado; vencida sem geração aparece nos vencidos.
  for (const sub of subscriptions) {
    if (sub.status !== 'active') continue;
    for (const date of expandSubscriptionOccurrences(
      sub,
      transactions,
      today,
      last
    )) {
      if (date >= first && date <= last) {
        totals.subscriptionCents += sub.amountCents;
      }
      addItem({
        id: `sub:${sub.id}:${date}`,
        kind: 'subscription',
        date,
        title: sub.name,
        amountCents: -sub.amountCents,
        detail: sub.cardId
          ? 'Assinatura no cartão (entra na fatura)'
          : 'Assinatura a renovar',
        overdue: date < today,
      });
    }
  }

  // Recorrentes: ocorrências futuras da raiz geradora de cada série
  // (a raiz em si já é pendência/fatura acima), mesma regra
  // anti-duplo. No cartão entra na fatura do ciclo, como a compra.
  const recurringSplitGroups = new Map<
    string,
    { item: CalendarItem; parts: number; baseDetail: string }
  >();
  for (const root of selectRecurringRoots(transactions)) {
    const kind: CalendarItemKind =
      root.type === 'income'
        ? 'pending-income'
        : root.type === 'transfer'
          ? 'pending-transfer'
          : 'pending-expense';
    for (const date of expandRecurringRootOccurrences(
      root,
      transactions,
      today,
      last
    )) {
      if (date >= first && date <= last && !root.cardId) {
        if (root.type === 'income') totals.receivableCents += root.amountCents;
        else if (root.type === 'expense') {
          totals.payableCents += root.amountCents;
        }
      }
      const signed =
        root.type === 'income'
          ? root.amountCents
          : root.type === 'transfer'
            ? 0
            : -root.amountCents;
      const baseDetail = root.cardId
        ? 'Recorrente no cartão (entra na fatura)'
        : 'Recorrente previsto';
      if (root.splitGroupId) {
        const key = `${root.splitGroupId}:${date}`;
        const group = recurringSplitGroups.get(key);
        if (group) {
          group.item.amountCents += signed;
          group.parts += 1;
          continue;
        }
        const item: CalendarItem = {
          id: `recurring-split:${key}`,
          kind,
          date,
          title: root.title,
          amountCents: signed,
          detail: baseDetail,
          overdue: date < today,
        };
        recurringSplitGroups.set(key, { item, parts: 1, baseDetail });
        continue;
      }
      addItem({
        id: `recurring:${root.id}:${date}`,
        kind,
        date,
        title: root.title,
        amountCents: signed,
        detail: baseDetail,
        overdue: date < today,
      });
    }
  }
  for (const group of recurringSplitGroups.values()) {
    if (group.parts > 1) {
      group.item.detail = `${group.baseDetail} · dividido em ${group.parts} categorias`;
    }
    addItem(group.item);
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
