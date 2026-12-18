import type { Transaction } from '../types/lumen';
import { formatCentsToInput, parseBRLInputToCents } from './formatters';
import { isBalanceAdjustmentTx } from './balanceAdjustment.ts';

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

/* ---------------- Filtros, ordenação e persistência ---------------- */

export type TransactionFilterMode =
  | 'all'
  | Transaction['type']
  | 'card'
  | 'pending';

export type TransactionPeriod = 'month' | 'last30' | 'custom' | 'all';

export type TransactionSort =
  | 'date-desc'
  | 'date-asc'
  | 'amount-desc'
  | 'amount-asc';

export interface TransactionListFilters {
  query: string;
  mode: TransactionFilterMode;
  /** 'all', id de conta ou 'card:<id>'. */
  account: string;
  period: TransactionPeriod;
  customFrom: string;
  customTo: string;
  minAmountCents: number | null;
  maxAmountCents: number | null;
  sort: TransactionSort;
  /** Reconciliação com o extrato: todos, conferidos ou não conferidos. */
  reconciled: 'all' | 'yes' | 'no';
}

export const DEFAULT_TRANSACTION_FILTERS: TransactionListFilters = {
  query: '',
  mode: 'all',
  account: 'all',
  period: 'month',
  customFrom: '',
  customTo: '',
  minAmountCents: null,
  maxAmountCents: null,
  sort: 'date-desc',
  reconciled: 'all',
};

export const TRANSACTION_FILTERS_STORAGE_KEY = 'lumen-transaction-filters';

const FILTER_MODES: TransactionFilterMode[] = [
  'all',
  'income',
  'expense',
  'transfer',
  'card',
  'pending',
];
const PERIODS: TransactionPeriod[] = ['month', 'last30', 'custom', 'all'];
const SORTS: TransactionSort[] = [
  'date-desc',
  'date-asc',
  'amount-desc',
  'amount-asc',
];

function validISODate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  );
}

function validCentsOrNull(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0
    ? value
    : null;
}

/** Lê filtros persistidos tolerando lixo/versão antiga (nunca quebra). */
export function parsePersistedTransactionFilters(
  raw: string | null
): TransactionListFilters {
  if (!raw) return { ...DEFAULT_TRANSACTION_FILTERS };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const min = validCentsOrNull(parsed.minAmountCents);
    const max = validCentsOrNull(parsed.maxAmountCents);
    return {
      query: typeof parsed.query === 'string' ? parsed.query.slice(0, 120) : '',
      mode: FILTER_MODES.includes(parsed.mode as TransactionFilterMode)
        ? (parsed.mode as TransactionFilterMode)
        : 'all',
      account:
        typeof parsed.account === 'string' && parsed.account.length <= 160
          ? parsed.account
          : 'all',
      period: PERIODS.includes(parsed.period as TransactionPeriod)
        ? (parsed.period as TransactionPeriod)
        : 'month',
      customFrom: validISODate(parsed.customFrom) ? parsed.customFrom : '',
      customTo: validISODate(parsed.customTo) ? parsed.customTo : '',
      // Faixa invertida é corrigida, não vira recorte vazio silencioso.
      minAmountCents: min !== null && max !== null ? Math.min(min, max) : min,
      maxAmountCents: min !== null && max !== null ? Math.max(min, max) : max,
      sort: SORTS.includes(parsed.sort as TransactionSort)
        ? (parsed.sort as TransactionSort)
        : 'date-desc',
      reconciled:
        parsed.reconciled === 'yes' || parsed.reconciled === 'no'
          ? parsed.reconciled
          : 'all',
    };
  } catch {
    return { ...DEFAULT_TRANSACTION_FILTERS };
  }
}

export function serializeTransactionFilters(
  filters: TransactionListFilters
): string {
  return JSON.stringify(filters);
}

/** Início da janela "últimos 30 dias" (hoje incluso = 30 dias). */
export function last30StartISO(todayISO: string): string {
  const [y = 1970, m = 1, d = 1] = todayISO.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1, d) - 29 * 86_400_000);
  return start.toISOString().slice(0, 10);
}

/**
 * Compra de cartão pertence ao cartão, nunca à conta gravada em
 * registros antigos (accountId + cardId): filtro de conta só casa
 * lançamento sem cartão (ou transferência com destino na conta).
 */
export function matchesAccountFilter(
  tx: Pick<Transaction, 'accountId' | 'targetAccountId' | 'cardId'>,
  accountFilter: string
): boolean {
  if (accountFilter === 'all') return true;
  if (accountFilter.startsWith('card:')) {
    return tx.cardId === accountFilter.slice(5);
  }
  if (tx.cardId) return false;
  return tx.accountId === accountFilter || tx.targetAccountId === accountFilter;
}

export interface ApplyFiltersContext {
  selectedMonth: string;
  todayISO: string;
  categoryFilter: string;
  /** Texto extra de busca (conta/cartão) por lançamento. */
  extraText?: (tx: Transaction) => string;
}

/** Filtra e ordena a lista; função única da tela (e dos testes). */
export function applyTransactionFilters(
  transactions: Transaction[],
  filters: TransactionListFilters,
  context: ApplyFiltersContext
): Transaction[] {
  const last30Start = last30StartISO(context.todayISO);
  const filtered = transactions.filter((tx) => {
    if (filters.period === 'month' && !tx.date.startsWith(context.selectedMonth)) {
      return false;
    }
    if (
      filters.period === 'last30' &&
      (tx.date < last30Start || tx.date > context.todayISO)
    ) {
      return false;
    }
    if (filters.period === 'custom') {
      if (filters.customFrom && tx.date < filters.customFrom) return false;
      if (filters.customTo && tx.date > filters.customTo) return false;
    }
    if (filters.mode === 'pending' && tx.status === 'paid') return false;
    if (filters.mode === 'card' && !tx.cardId) return false;
    if (
      filters.mode !== 'all' &&
      filters.mode !== 'pending' &&
      filters.mode !== 'card' &&
      tx.type !== filters.mode
    ) {
      return false;
    }
    if (
      context.categoryFilter !== 'all' &&
      tx.category !== context.categoryFilter
    ) {
      return false;
    }
    if (!matchesAccountFilter(tx, filters.account)) return false;
    if (filters.reconciled === 'yes' && !tx.reconciledAt) return false;
    if (filters.reconciled === 'no' && tx.reconciledAt) return false;
    if (
      filters.minAmountCents !== null &&
      tx.amountCents < filters.minAmountCents
    ) {
      return false;
    }
    if (
      filters.maxAmountCents !== null &&
      tx.amountCents > filters.maxAmountCents
    ) {
      return false;
    }
    if (filters.query.trim()) {
      const extra = context.extraText?.(tx) ?? '';
      if (!matchesTransactionSearch(tx, filters.query, extra)) return false;
    }
    return true;
  });

  const byDateDesc = (a: Transaction, b: Transaction) =>
    b.date.localeCompare(a.date) || b.amountCents - a.amountCents;
  switch (filters.sort) {
    case 'date-asc':
      return filtered.sort(
        (a, b) => a.date.localeCompare(b.date) || b.amountCents - a.amountCents
      );
    case 'amount-desc':
      return filtered.sort(
        (a, b) => b.amountCents - a.amountCents || byDateDesc(a, b)
      );
    case 'amount-asc':
      return filtered.sort(
        (a, b) => a.amountCents - b.amountCents || byDateDesc(a, b)
      );
    default:
      return filtered.sort(byDateDesc);
  }
}

/**
 * Parcela antiga sem grupo: a compra diz "3/12" mas as outras
 * parcelas não existem como linhas (registro anterior às parcelas
 * futuras). Indicar, sem inventar as ausentes.
 */
export function isIncompleteInstallment(
  tx: Pick<Transaction, 'installmentTotal' | 'installmentGroupId'>
): boolean {
  return (tx.installmentTotal ?? 0) > 1 && !tx.installmentGroupId;
}

/* ---------------- Ações em lote ---------------- */

export type BulkAction = 'delete' | 'recategorize' | 'paid' | 'pending';

export interface BulkPlan {
  /** Linhas que a ação atinge (grupo de split inteiro, se selecionado). */
  targets: Transaction[];
  /** Motivo do bloqueio, quando a seleção não pode sofrer a ação. */
  blockedReason: string | null;
  totalCents: number;
}

/**
 * Plano de ação em lote, seguro por construção:
 * - parcela em grupo nunca entra em lote (escopo é decisão por compra;
 *   excluir/recategorizar "só esta" em massa distorceria o grupo);
 * - split só entra com o grupo inteiro selecionado, e recategorizar
 *   split é bloqueado (apagaria a divisão);
 * - o resto é idempotente: marcar paga quem já está paga não muda nada.
 */
export function planBulkAction(
  all: Transaction[],
  selectedIds: ReadonlySet<string>,
  action: BulkAction
): BulkPlan {
  const selected = all.filter((tx) => selectedIds.has(tx.id));
  const totalCents = selected.reduce((sum, tx) => sum + tx.amountCents, 0);
  if (selected.length === 0) {
    return { targets: [], blockedReason: 'Nenhum lançamento selecionado.', totalCents };
  }
  const installment = selected.filter((tx) => tx.installmentGroupId);
  if (installment.length > 0) {
    return {
      targets: [],
      blockedReason:
        'A seleção tem parcela(s) de compra parcelada. Tire-as da seleção: parcela se edita/exclui pelo escopo da compra, não em lote.',
      totalCents,
    };
  }
  const splitGroups = new Map<string, Transaction[]>();
  for (const tx of all) {
    if (!tx.splitGroupId) continue;
    const members = splitGroups.get(tx.splitGroupId) ?? [];
    members.push(tx);
    splitGroups.set(tx.splitGroupId, members);
  }
  for (const tx of selected) {
    if (!tx.splitGroupId) continue;
    if (action === 'recategorize') {
      return {
        targets: [],
        blockedReason:
          'A seleção tem lançamento dividido em categorias. Recategorizar em lote apagaria a divisão — edite a divisão no lançamento.',
        totalCents,
      };
    }
    const members = splitGroups.get(tx.splitGroupId) ?? [];
    if (members.some((member) => !selectedIds.has(member.id))) {
      return {
        targets: [],
        blockedReason:
          'A seleção tem só parte de um lançamento dividido. Selecione todas as partes para agir no grupo inteiro.',
        totalCents,
      };
    }
  }
  return { targets: selected, blockedReason: null, totalCents };
}

/* ---------------- PDF do recorte (sem biblioteca) ---------------- */

export interface TransactionsPdfSummary {
  incomeCents: number;
  expenseCents: number;
  transferCents: number;
  count: number;
  byCategory: Array<{ category: string; expenseCents: number; incomeCents: number }>;
}

/** Resumo do recorte: transferências fora de receitas/despesas. */
export function summarizeTransactions(
  transactions: Transaction[]
): TransactionsPdfSummary {
  let incomeCents = 0;
  let expenseCents = 0;
  let transferCents = 0;
  const categories = new Map<string, { expenseCents: number; incomeCents: number }>();
  for (const tx of transactions) {
    if (tx.type === 'transfer') {
      transferCents += tx.amountCents;
      continue;
    }
    // Ajuste de saldo não é receita nem despesa do recorte.
    if (isBalanceAdjustmentTx(tx)) continue;
    const entry = categories.get(tx.category) ?? { expenseCents: 0, incomeCents: 0 };
    if (tx.type === 'income') {
      incomeCents += tx.amountCents;
      entry.incomeCents += tx.amountCents;
    } else {
      expenseCents += tx.amountCents;
      entry.expenseCents += tx.amountCents;
    }
    categories.set(tx.category, entry);
  }
  return {
    incomeCents,
    expenseCents,
    transferCents,
    count: transactions.length,
    byCategory: [...categories.entries()]
      .map(([category, values]) => ({ category, ...values }))
      .sort(
        (a, b) =>
          b.expenseCents + b.incomeCents - (a.expenseCents + a.incomeCents)
      ),
  };
}

function pdfMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const reais = String(Math.floor(abs / 100)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    '.'
  );
  return `${sign}R$ ${reais},${String(abs % 100).padStart(2, '0')}`;
}

/** Escapa texto p/ string PDF em WinAnsi (acentos latinos preservados). */
function pdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function pdfBytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * PDF simples gerado no aparelho, sem biblioteca: resumo (totais e
 * categorias) + linhas do recorte, paginado. Fonte padrão Helvetica
 * (WinAnsi) — acentos do português saem corretos.
 */
export function buildTransactionsPdf(
  transactions: Transaction[],
  title: string
): Uint8Array {
  const summary = summarizeTransactions(transactions);
  const lines: Array<{ text: string; bold?: boolean; size?: number }> = [
    { text: title, bold: true, size: 16 },
    { text: `${summary.count} lançamento(s) neste recorte`, size: 10 },
    { text: '', size: 10 },
    { text: 'Resumo', bold: true, size: 12 },
    { text: `Receitas: ${pdfMoney(summary.incomeCents)}` },
    { text: `Despesas: ${pdfMoney(-summary.expenseCents)}` },
    {
      text: `Saldo (receitas - despesas): ${pdfMoney(summary.incomeCents - summary.expenseCents)}`,
    },
  ];
  if (summary.transferCents > 0) {
    lines.push({
      text: `Transferências (fora dos totais): ${pdfMoney(summary.transferCents)}`,
    });
  }
  if (summary.byCategory.length > 0) {
    lines.push({ text: '', size: 10 }, { text: 'Por categoria', bold: true, size: 12 });
    for (const entry of summary.byCategory) {
      const parts: string[] = [];
      if (entry.expenseCents > 0) parts.push(`despesas ${pdfMoney(-entry.expenseCents)}`);
      if (entry.incomeCents > 0) parts.push(`receitas ${pdfMoney(entry.incomeCents)}`);
      lines.push({ text: `${entry.category}: ${parts.join(' · ')}` });
    }
  }
  lines.push({ text: '', size: 10 }, { text: 'Lançamentos', bold: true, size: 12 });
  for (const tx of transactions) {
    const [year, month, day] = tx.date.split('-');
    const dateBR = year && month && day ? `${day}/${month}/${year}` : tx.date;
    const signed =
      tx.type === 'expense' ? -tx.amountCents : tx.amountCents;
    const label =
      tx.type === 'transfer' ? 'Transferência' : tx.category;
    lines.push({
      text: `${dateBR}  ${tx.title.slice(0, 48)}  (${label})  ${pdfMoney(signed)}${tx.status === 'pending' ? '  [pendente]' : ''}`,
      size: 9,
    });
  }

  const LINES_PER_PAGE = 46;
  const pages: Array<typeof lines> = [];
  for (let i = 0; i < lines.length; i += LINES_PER_PAGE) {
    pages.push(lines.slice(i, i + LINES_PER_PAGE));
  }
  if (pages.length === 0) pages.push([]);

  const objects: string[] = [];
  // 1 catálogo, 2 páginas, 3/4 fontes; depois página+conteúdo por página.
  const pageObjectIds = pages.map((_, i) => 5 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] =
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((pageLines, pageIndex) => {
    const contentId = 6 + pageIndex * 2;
    objects[pageObjectIds[pageIndex]!] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    let y = 800;
    const commands: string[] = [];
    for (const line of pageLines) {
      const size = line.size ?? 10;
      if (line.text) {
        commands.push(
          `BT /${line.bold ? 'F2' : 'F1'} ${size} Tf 42 ${y} Td (${pdfText(line.text)}) Tj ET`
        );
      }
      y -= size + 6;
    }
    const stream = commands.join('\n');
    objects[contentId] =
      `<< /Length ${pdfBytes(stream).length} >>\nstream\n${stream}\nendstream`;
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdfBytes(pdf).length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefStart = pdfBytes(pdf).length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return pdfBytes(pdf);
}
