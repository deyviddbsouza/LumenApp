import type {
  Account,
  Budget,
  CashflowPoint,
  CreditCard,
  CustomCategory,
  Goal,
  GoalContributionRecord,
  Subscription,
  Transaction,
} from '../types/lumen';
import { addDaysISO, formatDateBR, getTodayISO } from '../utils/formatters';
import { getCardInvoiceSummary } from '../utils/cardInvoiceCycle';
import { dueDateInMonth } from '../utils/reminders';

export { getCardInvoiceSummary } from '../utils/cardInvoiceCycle';
export type {
  CardInvoiceCycle,
  CardInvoiceSummary,
} from '../utils/cardInvoiceCycle';

export interface LumenState {
  accounts: Account[];
  cards: CreditCard[];
  transactions: Transaction[];
  subscriptions: Subscription[];
  budgets: Budget[];
  goals: Goal[];
  goalContributions: GoalContributionRecord[];
  categories: CustomCategory[];
  /** Transitório: ocorrências geradas neste carregamento (aviso). */
  generatedOccurrences?: { count: number; capped: boolean; skippedBacklog?: number };
}

export function createEmptyState(): LumenState {
  return {
    accounts: [],
    cards: [],
    transactions: [],
    subscriptions: [],
    budgets: [],
    goals: [],
    goalContributions: [],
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
 * Fatura atual do cartão pelo ciclo de fechamento/vencimento
 * (utils/cardInvoiceCycle): compra depois do fechamento pertence à
 * próxima fatura, não a esta. É exatamente o líquido que
 * payCardInvoice cobra — exibido == cobrado.
 */
export function getCardOpenInvoiceCents(
  card: CreditCard,
  transactions: Transaction[],
  referenceDate: string = getTodayISO()
): number {
  return getCardInvoiceSummary(card, transactions, referenceDate).openCents;
}

/**
 * Próximas faturas: ciclos seguintes ao atual (compras após o
 * fechamento e parcelas futuras). Não entram na fatura atual nem no
 * pagamento, mas comprometem o limite. Líquido de créditos, nunca
 * negativo.
 */
export function getCardFutureInstallments(
  card: CreditCard,
  transactions: Transaction[],
  referenceDate: string = getTodayISO()
): { totalCents: number; count: number } {
  const summary = getCardInvoiceSummary(card, transactions, referenceDate);
  return { totalCents: summary.nextCents, count: summary.nextCount };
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

  // Fatura atual de cada cartão pela fonte única de ciclo, com o
  // mesmo `today` da projeção: desconta o openCents exibido no
  // vencimento do ciclo (antes: qualquer dia igual ao dueDay, com
  // clamp inexistente e até desconto em dobro no horizonte).
  // Vencida ou sem ciclo: sai no dia seguinte (imediato), uma vez só.
  const cardInvoices = state.cards.flatMap((card) => {
    const summary = getCardInvoiceSummary(card, state.transactions, today);
    if (summary.openCents <= 0) return [];
    let dueDate = summary.cycle?.dueDate;
    if (!dueDate && Number.isInteger(card.dueDay) && card.dueDay >= 1 && card.dueDay <= 31) {
      const [y = 0, m = 1] = today.split('-').map(Number);
      dueDate = dueDateInMonth(y, m, card.dueDay);
      if (dueDate < today) {
        dueDate = dueDateInMonth(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, card.dueDay);
      }
    }
    if (!dueDate || dueDate <= today) dueDate = addDaysISO(today, 1);
    return [{ card, openCents: summary.openCents, dueDate }];
  });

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

      for (const cardInvoice of cardInvoices) {
        if (cardInvoice.dueDate === isoDate) {
          runningBalance -= cardInvoice.openCents;
          dayEvents.push(
            `Venc. ${cardInvoice.card.issuer} ${cardInvoice.card.name}`
          );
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
