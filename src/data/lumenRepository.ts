import type {
  Account,
  Budget,
  CashflowPoint,
  CreditCard,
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
}

export interface ILumenRepository {
  load(): LumenState;
  save(state: LumenState): void;
  clear(): LumenState;
}

const LEGACY_STORAGE_KEY = 'lumen_finance_state_v1';
const STORAGE_KEY = 'lumen_mobills_clean_v2';

export function createEmptyState(): LumenState {
  return {
    accounts: [],
    cards: [],
    transactions: [],
    subscriptions: [],
    budgets: [],
    goals: [],
  };
}

/**
 * Clean local repository starting with ZERO fictional data.
 * Ready to swap for @supabase/supabase-js queries without touching UI components.
 */
export const lumenRepository: ILumenRepository = {
  load(): LumenState {
    try {
      // Remove legacy dummy seed cache if present
      if (window.localStorage.getItem(LEGACY_STORAGE_KEY)) {
        window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyState();
      const parsed = JSON.parse(raw) as Partial<LumenState>;
      return {
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        cards: Array.isArray(parsed.cards) ? parsed.cards : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
        budgets: Array.isArray(parsed.budgets) ? parsed.budgets : [],
        goals: Array.isArray(parsed.goals) ? parsed.goals : [],
      };
    } catch {
      return createEmptyState();
    }
  },
  save(state: LumenState): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors gracefully
    }
  },
  clear(): LumenState {
    const empty = createEmptyState();
    this.save(empty);
    return empty;
  },
};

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
 * Computes open invoice amount for a credit card from unpaid card expenses.
 */
export function getCardOpenInvoiceCents(
  card: CreditCard,
  transactions: Transaction[]
): number {
  return transactions
    .filter(
      (tx) =>
        tx.cardId === card.id &&
        tx.type === 'expense' &&
        tx.status === 'pending'
    )
    .reduce((sum, tx) => sum + tx.amountCents, 0);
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
