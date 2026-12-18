import type {
  Account,
  Budget,
  CashflowPoint,
  CreditCard,
  CustomCategory,
  Goal,
  Subscription,
  Transaction,
} from '../types/lumen';
import { addDaysISO, formatDateBR, getTodayISO } from '../utils/formatters';

export interface LumenState {
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  subscriptions: Subscription[];
  budgets: Budget[];
  goals: Goal[];
  categories: CustomCategory[];
}

export function createEmptyState(): LumenState {
  return {
    accounts: [],
    cards: [],
    transactions: [],
    subscriptions: [],
    budgets: [],
    goals: [],
    categories: [],
  };
}

/**
 * Computes real-time balance for an account from its initial balance + paid transactions.
 * Credit card purchases do not deduct from bank accounts until the invoice is paid.
 */
export function getAccountBalanceCents(
  account: Account,
  transactions: Transaction[]
): number {
  let balance = account.initialBalanceCents;
  for (const tx of transactions) {
    if (tx.status !== 'paid') continue;

    if (tx.type === 'transfer') {
      if (tx.accountId === account.id) balance -= tx.amountCents;
      if (tx.targetAccountId === account.id) balance += tx.amountCents;
      continue;
    }

    // Credit card expenses stay on the card invoice until paid
    if (tx.cardId) continue;

    if (tx.accountId === account.id) {
      balance += tx.type === 'income' ? tx.amountCents : -tx.amountCents;
    }
  }
  return balance;
}

/**
 * Computes the open invoice amount for a credit card: pending expenses
 * due up to the reference date, minus pending credits/refunds (income
 * posted to the card) due up to the same date. Future-dated purchases
 * (next cycles/installments) are not part of the open invoice yet.
 * Never negative. This is exactly what payCardInvoice charges (net), so
 * displayed == charged.
 */
export function getCardOpenInvoiceCents(
  card: CreditCard,
  transactions: Transaction[],
  referenceDate: string = getTodayISO()
): number {
  const total = transactions
    .filter(
      (tx) =>
        tx.cardId === card.id &&
        tx.status === 'pending' &&
        tx.date <= referenceDate &&
        (tx.type === 'expense' || tx.type === 'income')
    )
    .reduce(
      (sum, tx) =>
        sum + (tx.type === 'expense' ? tx.amountCents : -tx.amountCents),
      0
    );
  return Math.max(0, total);
}

/**
 * Parcelas futuras do cartão: pendentes com data depois da referência
 * (próximas faturas). Não entram na fatura aberta nem no pagamento,
 * mas comprometem o limite — por isso aparecem separadas na tela de
 * cartões. Líquido de créditos futuros, nunca negativo.
 */
export function getCardFutureInstallments(
  card: CreditCard,
  transactions: Transaction[],
  referenceDate: string = getTodayISO()
): { totalCents: number; count: number } {
  let totalCents = 0;
  let count = 0;
  for (const tx of transactions) {
    if (
      tx.cardId !== card.id ||
      tx.status !== 'pending' ||
      tx.date <= referenceDate ||
      (tx.type !== 'expense' && tx.type !== 'income')
    ) {
      continue;
    }
    totalCents += tx.type === 'expense' ? tx.amountCents : -tx.amountCents;
    if (tx.type === 'expense') count += 1;
  }
  return { totalCents: Math.max(0, totalCents), count };
}

/**
 * Computes spent amount for a category budget within a specific YYYY-MM month.
 */
export function getBudgetSpentCents(
  category: string,
  monthKey: string,
  transactions: Transaction[]
): number {
  return transactions
    .filter(
      (tx) =>
        tx.type === 'expense' &&
        tx.category === category &&
        tx.date.startsWith(monthKey)
    )
    .reduce((sum, tx) => sum + tx.amountCents, 0);
}

/**
 * Projects daily cashflow from real account balances, pending/recurring transactions,
 * and active subscriptions.
 */
export function buildCashflowProjection(
  state: LumenState,
  horizonDays: 30 | 60 | 90
): CashflowPoint[] {
  const today = getTodayISO();
  const totalAccountsCents = state.accounts.reduce(
    (sum, acc) => sum + getAccountBalanceCents(acc, state.transactions),
    0
  );

  const activeSubs = state.subscriptions.filter((s) => s.status === 'active');

  const recurringIncomeMap = new Map<number, number>();
  const recurringExpenseMap = new Map<number, number>();

  for (const tx of state.transactions) {
    if (!tx.isRecurring) continue;
    const dom = Number(tx.date.split('-')[2]) || 1;
    if (tx.type === 'income') {
      recurringIncomeMap.set(dom, (recurringIncomeMap.get(dom) ?? 0) + tx.amountCents);
    } else if (tx.type === 'expense' && !tx.cardId) {
      recurringExpenseMap.set(dom, (recurringExpenseMap.get(dom) ?? 0) + tx.amountCents);
    }
  }

  let runningBalance = totalAccountsCents;
  const points: CashflowPoint[] = [];

  for (let dayOffset = 0; dayOffset <= horizonDays; dayOffset++) {
    const isoDate = addDaysISO(today, dayOffset);
    const dayOfMonth = Number(isoDate.split('-')[2]);
    const dayEvents: string[] = [];

    if (dayOffset > 0) {
      for (const tx of state.transactions) {
        if (tx.date === isoDate && tx.status === 'pending' && !tx.cardId) {
          const delta = tx.type === 'income' ? tx.amountCents : -tx.amountCents;
          runningBalance += delta;
          dayEvents.push(tx.title);
        }
      }

      for (const sub of activeSubs) {
        const subDay = Number(sub.nextBillingDate.split('-')[2]) || 1;
        if (subDay === dayOfMonth) {
          const monthlyCost =
            sub.billingCycle === 'yearly'
              ? Math.round(sub.amountCents / 12)
              : sub.amountCents;
          runningBalance -= monthlyCost;
          dayEvents.push(`Assinatura: ${sub.name}`);
        }
      }

      if (dayOffset > 28) {
        const recInc = recurringIncomeMap.get(dayOfMonth) ?? 0;
        const recExp = recurringExpenseMap.get(dayOfMonth) ?? 0;
        if (recInc > 0) {
          runningBalance += recInc;
          dayEvents.push('Receita recorrente');
        }
        if (recExp > 0) {
          runningBalance -= recExp;
          dayEvents.push('Despesa recorrente');
        }
      }

      for (const card of state.cards) {
        if (card.dueDay === dayOfMonth && dayOffset <= 31) {
          const invoice = getCardOpenInvoiceCents(card, state.transactions);
          if (invoice > 0) {
            runningBalance -= invoice;
            dayEvents.push(`Venc. ${card.issuer} ${card.name}`);
          }
        }
      }
    }

    points.push({
      date: isoDate,
      label: dayOffset === 0 ? 'Hoje' : formatDateBR(isoDate),
      balanceCents: runningBalance,
      dayEvents,
    });
  }

  return points;
}
