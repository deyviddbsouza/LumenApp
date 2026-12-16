import type { Transaction } from '../types/lumen';
import { formatCentsToInput, parseBRLInputToCents } from './formatters';

/**
 * Lógica pura da lista de Transações: busca (sem acento e por valor),
 * selo de pendência vencida, paginação e exportação CSV para o Excel
 * brasileiro. Separada da view para ser testável sem renderizar.
 */

/** Remove acentos e baixa a caixa: "Café" e "cafe" viram o mesmo texto. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * A busca casa com texto (título/categoria/conta/cartão, sem acento) ou
 * com o valor: "150", "150,00" e "1.250" encontram pelo valor em
 * centavos; trechos do valor formatado ("250,0") também encontram.
 */
export function matchesTransactionSearch(
  tx: Pick<Transaction, 'title' | 'category' | 'amountCents'>,
  rawQuery: string,
  extraText = ''
): boolean {
  const query = normalizeSearchText(rawQuery);
  if (!query) return true;

  const haystack = normalizeSearchText(
    `${tx.title} ${tx.category} ${extraText}`
  );
  if (haystack.includes(query)) return true;

  // Busca por valor só quando a consulta é numérica (com R$/pontos/vírgula),
  // para "cafe150" não virar busca de valor.
  const numericQuery = rawQuery.replace(/r\$/gi, '').trim();
  if (!/^-?[\d.,\s]+$/.test(numericQuery)) return false;

  const parsedCents = parseBRLInputToCents(numericQuery);
  if (parsedCents !== null && Math.abs(parsedCents) === tx.amountCents) {
    return true;
  }
  const formatted = formatCentsToInput(tx.amountCents);
  return formatted.includes(numericQuery.replace(/\s/g, ''));
}

export interface PendingDueBadge {
  kind: 'overdue' | 'today';
  /** Dias de atraso (0 quando vence hoje). */
  days: number;
  label: string;
}

function daysBetweenISO(fromISO: string, toISO: string): number {
  // Default NaN: data malformada segue retornando NaN, como com undefined.
  const [fy = NaN, fm = NaN, fd = NaN] = fromISO.split('-').map(Number);
  const [ty = NaN, tm = NaN, td = NaN] = toISO.split('-').map(Number);
  const from = Date.UTC(fy, fm - 1, fd);
  const to = Date.UTC(ty, tm - 1, td);
  return Math.round((to - from) / 86_400_000);
}

/**
 * Selo de pendência vencida/vencendo hoje. Compras no cartão ficam fora:
 * "pendente" nelas significa "na fatura", e a data é a da compra — o
 * vencimento relevante é o da fatura (já avisado nos lembretes).
 */
export function pendingDueBadge(
  tx: Pick<Transaction, 'status' | 'date' | 'cardId'>,
  todayISO: string
): PendingDueBadge | null {
  if (tx.status !== 'pending' || tx.cardId) return null;
  const diff = daysBetweenISO(tx.date, todayISO);
  if (diff > 0) {
    return {
      kind: 'overdue',
      days: diff,
      label: diff === 1 ? 'Atrasado há 1 dia' : `Atrasado há ${diff} dias`,
    };
  }
  if (diff === 0) return { kind: 'today', days: 0, label: 'Vence hoje' };
  return null;
}

export const TRANSACTIONS_PAGE_SIZE = 50;

/** Recorte da paginação "Carregar mais" (nunca além do total). */
export function pageSlice<T>(items: T[], visibleCount: number): T[] {
  return items.slice(0, Math.max(0, visibleCount));
}

/* ---------------- CSV para o Excel brasileiro ---------------- */

const CSV_TYPE_LABEL: Record<Transaction['type'], string> = {
  income: 'Receita',
  expense: 'Despesa',
  transfer: 'Transferência',
};

const CSV_STATUS_LABEL: Record<Transaction['status'], string> = {
  paid: 'Pago/Efetivado',
  pending: 'Pendente',
};

/**
 * Protege contra injeção de fórmula: célula de texto começando com
 * =, +, - ou @ ganha apóstrofo na frente e o Excel a trata como texto.
 */
export function csvTextCell(value: string): string {
  const guarded = /^[=+\-@]/.test(value.trimStart()) ? `'${value}` : value;
  return /[";\n\r]/.test(guarded)
    ? `"${guarded.replace(/"/g, '""')}"`
    : guarded;
}

/** Centavos → decimal com vírgula, sem separador de milhar ("-1234,56"). */
export function csvAmountCell(signedCents: number): string {
  const sign = signedCents < 0 ? '-' : '';
  const abs = Math.abs(signedCents);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

/**
 * CSV com separador ";" e vírgula decimal (Excel em português abre em
 * colunas sem assistente), BOM para acentos e datas em DD/MM/AAAA.
 */
export function buildTransactionsCsv(
  transactions: Array<
    Pick<Transaction, 'date' | 'title' | 'category' | 'type' | 'status' | 'amountCents'>
  >
): string {
  const header = 'Data;Descrição;Categoria;Tipo;Situação;Valor (BRL)';
  const rows = transactions.map((tx) => {
    const [year, month, day] = tx.date.split('-');
    const dateBR = year && month && day ? `${day}/${month}/${year}` : tx.date;
    const signedCents =
      tx.type === 'expense' ? -tx.amountCents : tx.amountCents;
    return [
      csvTextCell(dateBR),
      csvTextCell(tx.title),
      csvTextCell(tx.category),
      csvTextCell(CSV_TYPE_LABEL[tx.type]),
      csvTextCell(CSV_STATUS_LABEL[tx.status]),
      csvAmountCell(signedCents),
    ].join(';');
  });
  return '\uFEFF' + [header, ...rows].join('\n');
}
