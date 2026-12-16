import type { Transaction } from '../types/lumen';

export interface TransactionDayGroup {
  date: string;
  label: string;
  totalCents: number;
  transactions: Transaction[];
}

const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftISODate(isoDate: string, days: number): string {
  const [year = NaN, month = NaN, day = NaN] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return toISODate(date);
}

export function formatTransactionDayLabel(
  isoDate: string,
  referenceDate: Date | string = new Date()
): string {
  const referenceISO =
    typeof referenceDate === 'string' ? referenceDate : toISODate(referenceDate);
  const [year, month, day] = isoDate.split('-').map(Number);

  if (!year || !month || !day || month < 1 || month > 12) return isoDate;

  const dateLabel = `${day} de ${MONTH_NAMES[month - 1]}`;
  const referenceYear = Number(referenceISO.slice(0, 4));
  const fullLabel = year === referenceYear ? dateLabel : `${dateLabel} de ${year}`;

  if (isoDate === referenceISO) return `Hoje · ${fullLabel}`;
  if (isoDate === shiftISODate(referenceISO, -1)) return `Ontem · ${fullLabel}`;
  return fullLabel;
}

/**
 * Valor líquido usado nos totais: receitas somam, despesas subtraem e
 * transferências não alteram o patrimônio (mesma regra do resumo da tela).
 */
export function transactionNetCents(
  transaction: Pick<Transaction, 'type' | 'amountCents'>
): number {
  if (transaction.type === 'income') return transaction.amountCents;
  if (transaction.type === 'expense') return -transaction.amountCents;
  return 0;
}

/**
 * Agrupa preservando a ordem recebida (a tela já ordena da mais recente
 * para a mais antiga), sem reordenar itens dentro do mesmo dia.
 */
export function groupTransactionsByDay(
  transactions: Transaction[],
  referenceDate: Date | string = new Date()
): TransactionDayGroup[] {
  const groups: TransactionDayGroup[] = [];
  const byDate = new Map<string, TransactionDayGroup>();

  for (const transaction of transactions) {
    let group = byDate.get(transaction.date);
    if (!group) {
      group = {
        date: transaction.date,
        label: formatTransactionDayLabel(transaction.date, referenceDate),
        totalCents: 0,
        transactions: [],
      };
      byDate.set(transaction.date, group);
      groups.push(group);
    }
    group.transactions.push(transaction);
    group.totalCents += transactionNetCents(transaction);
  }

  return groups;
}
