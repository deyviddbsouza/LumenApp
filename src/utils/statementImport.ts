import { suggestCategory } from './formatters';
import type { Transaction, TransactionType } from '../types/lumen';

export interface StatementEntry {
  /** Stable key within the file (FITID when available). */
  externalId?: string;
  date: string; // YYYY-MM-DD
  title: string;
  amountCents: number; // always positive
  type: Extract<TransactionType, 'income' | 'expense'>;
  category: string;
}

export interface StatementBalance {
  /** Saldo final informado pelo banco, em centavos (pode ser negativo). */
  amountCents: number;
  /** Data do saldo (YYYY-MM-DD), quando o arquivo informa. */
  date?: string;
  source: 'ofx-ledger' | 'csv-balance-column' | 'csv-balance-row' | 'pdf-balance';
}

export interface ParsedStatement {
  format: 'ofx' | 'csv' | 'pdf';
  entries: StatementEntry[];
  skipped: number;
  /** Saldo final do extrato, quando identificável com segurança. */
  statementBalance?: StatementBalance;
}

/*
 * Tetos de importação (arquivo malicioso/gigante não pode travar o
 * aparelho nem estourar a memória com cópias do conteúdo):
 * - Arquivo até 10 MiB: extrato OFX/CSV de anos são poucos MB de
 *   texto; PDF mensal costuma ter < 2 MB e um anual detalhado,
 *   poucos MB. 10 MiB é folga larga sem deixar um arquivo de
 *   centenas de MB entrar no arrayBuffer/decode/parse.
 * - Até 50.000 linhas/lançamentos por importação: ~500 lançamentos
 *   por mês (uso intenso) por mais de 8 anos. Acima disso, importar
 *   em partes por período — a prévia também renderiza uma linha por
 *   lançamento, então o teto protege a tela, não só o parser.
 */
export const MAX_STATEMENT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_STATEMENT_LINES = 50_000;

export const STATEMENT_FILE_TOO_LARGE_MESSAGE =
  'Esse arquivo é grande demais para importar (limite de 10 MB). Exporte um período menor do extrato, ou em OFX/CSV, e tente de novo.';

export const STATEMENT_TOO_MANY_LINES_MESSAGE = `Esse extrato tem linhas demais para importar de uma vez (limite de ${MAX_STATEMENT_LINES.toLocaleString('pt-BR')} linhas). Exporte um período menor e importe em partes.`;

/** Erro de teto de importação: a mensagem já é a final, em pt-BR. */
export class StatementImportTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StatementImportTooLargeError';
  }
}

function assertStatementLineCount(count: number): void {
  if (count > MAX_STATEMENT_LINES) {
    throw new StatementImportTooLargeError(
      STATEMENT_TOO_MANY_LINES_MESSAGE
    );
  }
}

/** Decodes statement bytes, falling back to windows-1252 (common in BR OFX). */
export function decodeStatementBytes(bytes: ArrayBuffer): string {
  if (bytes.byteLength > MAX_STATEMENT_FILE_BYTES) {
    throw new StatementImportTooLargeError(
      STATEMENT_FILE_TOO_LARGE_MESSAGE
    );
  }
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  const replacements = (utf8.match(/\uFFFD/g) ?? []).length;
  if (replacements > 2) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
  return utf8;
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[-–—\s]+|[-–—\s]+$/g, '')
    .trim()
    .slice(0, 120);
}


/** True only for real calendar dates ("2026-02-31" is rejected). */
export function isValidCalendarDate(isoDate: string): boolean {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function toEntry(
  date: string,
  rawTitle: string,
  signedCents: number,
  externalId?: string
): StatementEntry | null {
  const title = cleanTitle(rawTitle);
  if (!title || signedCents === 0 || !isValidCalendarDate(date)) {
    return null;
  }
  // Balance rows ("Saldo do dia", "Saldo anterior"...) are not transactions.
  const normalizedTitle = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (normalizedTitle.startsWith('saldo')) return null;
  const type = signedCents > 0 ? 'income' : 'expense';
  return {
    externalId,
    date,
    title,
    amountCents: Math.abs(signedCents),
    type,
    category: suggestCategory(title, type),
  };
}

/* ------------------------------- OFX ------------------------------- */

function ofxTag(block: string, tag: string): string | undefined {
  // Handles both SGML (<TAG>value) and XML (<TAG>value</TAG>) styles.
  const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'));
  return match?.[1]?.trim();
}

function parseOfxLedgerBalance(content: string): StatementBalance | undefined {
  // <LEDGERBAL><BALAMT>1234.56<DTASOF>20261215...</LEDGERBAL>
  const block = content.match(/<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|$)/i)?.[1];
  if (!block) return undefined;
  const amountCents = parseCsvAmountCents(ofxTag(block, 'BALAMT') ?? '');
  if (amountCents === null) return undefined;
  const asOf = ofxTag(block, 'DTASOF') ?? '';
  const dateMatch = asOf.match(/^(\d{4})(\d{2})(\d{2})/);
  const date = dateMatch
    ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`
    : undefined;
  return {
    amountCents,
    date: date && isValidCalendarDate(date) ? date : undefined,
    source: 'ofx-ledger',
  };
}

export function parseOfx(content: string): ParsedStatement {
  const entries: StatementEntry[] = [];
  let skipped = 0;
  const blocks = content.split(/<STMTTRN>/i).slice(1);
  assertStatementLineCount(blocks.length);

  for (const block of blocks) {
    const posted = ofxTag(block, 'DTPOSTED') ?? '';
    const dateMatch = posted.match(/^(\d{4})(\d{2})(\d{2})/);
    const amountRaw = ofxTag(block, 'TRNAMT') ?? '';
    const amountCents = parseCsvAmountCents(amountRaw);
    const title =
      ofxTag(block, 'NAME') || ofxTag(block, 'MEMO') || 'Lançamento';
    const memo = ofxTag(block, 'MEMO');
    const fullTitle =
      memo && memo.toLowerCase() !== title.toLowerCase()
        ? `${title} - ${memo}`
        : title;

    if (!dateMatch || amountCents === null) {
      skipped++;
      continue;
    }
    const entry = toEntry(
      `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`,
      fullTitle,
      amountCents,
      ofxTag(block, 'FITID')
    );
    if (entry) entries.push(entry);
    else skipped++;
  }

  return {
    format: 'ofx',
    entries,
    skipped,
    statementBalance: parseOfxLedgerBalance(content),
  };
}

/* ------------------------------- CSV ------------------------------- */

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsvDate(raw: string): string | null {
  const value = raw.trim();
  let match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  const [, day, month, year] = match ?? [];
  if (day && month && year) {
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  match = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/);
  const [, shortDay, shortMonth, shortYear] = match ?? [];
  if (shortDay && shortMonth && shortYear) {
    return `20${shortYear}-${shortMonth.padStart(2, '0')}-${shortDay.padStart(2, '0')}`;
  }
  return null;
}

function parseCsvAmountCents(raw: string): number | null {
  let value = raw.replace(/[R$\s]/g, '').replace(/\u2212/g, '-').trim();
  if (!value) return null;
  let sign = 1;
  // Some banks mark debit/credit with a trailing D/C instead of a sign.
  const dcMatch = value.match(/^(.+?)([DC])$/i);
  const [, dcValue, dcFlag] = dcMatch ?? [];
  if (dcValue && dcFlag && /\d/.test(dcValue)) {
    sign = dcFlag.toUpperCase() === 'D' ? -1 : 1;
    value = dcValue;
  }
  if (value.startsWith('-') || value.endsWith('-')) sign = -1;
  if (value.startsWith('(') && value.endsWith(')')) sign = -1;
  value = value.replace(/[-()]/g, '');
  // "1.250,90" (BR), "1250.90" (US), "1.250" (milhar sem centavos) or "1250"
  const normalized = value.includes(',')
    ? value.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(value)
      ? value.replace(/\./g, '')
      : value;
  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  return sign * Math.round(num * 100);
}

const DATE_HEADERS = ['data', 'date', 'dt', 'data lancamento', 'data do lancamento'];
const TITLE_HEADERS = [
  'descricao',
  'historico',
  'memo',
  'title',
  'lancamento',
  'detalhes',
  'estabelecimento',
  // PicPay: data,hora,tipo,"origem / destino",valor,"forma de pagamento"
  'origem / destino',
  'origem',
  'destino',
  'favorecido',
  'beneficiario',
];
const AMOUNT_HEADERS = ['valor', 'amount', 'montante', 'valor (brl)', 'quantia'];

function normalizeHeader(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function parseCsv(content: string): ParsedStatement {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  assertStatementLineCount(lines.length);
  if (lines.length === 0) return { format: 'csv', entries: [], skipped: 0 };

  // Find the header row, trying each common delimiter. Some banks prepend
  // metadata lines, separate credit/debit columns, or use tabs.
  let delimiter = ',';
  let headerIndex = -1;
  let dateCol = 0;
  let titleCol = 1;
  let amountCol = 2;
  let creditCol = -1;
  let debitCol = -1;
  let balanceCol = -1;

  outer: for (let i = 0; i < Math.min(lines.length, 15); i++) {
    for (const candidate of [';', ',', '\t', '|']) {
      const headers = splitCsvLine(lines[i] ?? '', candidate).map(normalizeHeader);
      if (headers.length < 3) continue;
      const d = headers.findIndex((h) =>
        DATE_HEADERS.some((k) => h.includes(k))
      );
      if (d < 0) continue;
      const credit = headers.findIndex(
        (h) => h.includes('credito') || h === 'entrada' || h === 'entradas'
      );
      const debit = headers.findIndex(
        (h) => h.includes('debito') || h === 'saida' || h === 'saidas'
      );
      const a = headers.findIndex(
        (h) =>
          !h.includes('saldo') &&
          AMOUNT_HEADERS.some((k) => h === k || h.startsWith(k))
      );
      const bal = headers.findIndex((h) => h.includes('saldo'));
      if (a < 0 && credit < 0 && debit < 0) continue;

      delimiter = candidate;
      headerIndex = i;
      dateCol = d;
      amountCol = a;
      creditCol = credit;
      debitCol = debit;
      balanceCol = bal;
      let t = -1;
      for (const keyword of TITLE_HEADERS) {
        t = headers.findIndex(
          (h, idx) =>
            idx !== d && idx !== a && idx !== credit && idx !== debit && idx !== bal &&
            h.includes(keyword)
        );
        if (t >= 0) break;
      }
      titleCol =
        t >= 0
          ? t
          : headers.findIndex(
              (h, idx) =>
                idx !== d && idx !== a && idx !== credit && idx !== debit &&
                idx !== bal &&
                // Hora/forma de pagamento nunca são o título (PicPay põe
                // "hora" logo após a data e o título viraria "14:32").
                !/^(hora|horario|time|forma de pagamento)$/.test(h)
            );
      break outer;
    }
  }

  if (headerIndex < 0) {
    // No header: guess the delimiter from the first data line.
    delimiter =
      [';', '\t', '|', ','].find((candidate) =>
        (lines[0] ?? '').includes(candidate)
      ) ?? ',';
  }

  const entries: StatementEntry[] = [];
  let skipped = 0;
  // Candidatos a saldo final: coluna de saldo (saldo após cada lançamento)
  // e linhas explícitas de saldo final/atual. A escolha é pela data mais
  // recente — extratos vêm em ordem crescente ou decrescente.
  const balanceCandidates: Array<{
    date: string;
    index: number;
    amountCents: number;
    source: StatementBalance['source'];
    explicitFinal: boolean;
  }> = [];
  const start = headerIndex >= 0 ? headerIndex + 1 : 0;
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i] ?? '', delimiter);
    const date = parseCsvDate(cells[dateCol] ?? '');
    let cents: number | null;
    if (amountCol >= 0) {
      cents = parseCsvAmountCents(cells[amountCol] ?? '');
    } else {
      // Separate credit/debit columns: amount = credit - debit.
      const credit =
        creditCol >= 0
          ? Math.abs(parseCsvAmountCents(cells[creditCol] ?? '') ?? 0)
          : 0;
      const debit =
        debitCol >= 0
          ? Math.abs(parseCsvAmountCents(cells[debitCol] ?? '') ?? 0)
          : 0;
      cents = credit - debit;
    }
    let title = cells[titleCol] ?? '';
    if (!title.trim()) {
      title =
        cells.find(
          (cell, idx) =>
            idx !== dateCol && idx !== amountCol && /[a-zA-Z]/.test(cell)
        ) ?? '';
    }
    const normalizedTitle = normalizeHeader(title);
    const explicitFinal =
      /saldo (final|atual|disponivel|em conta)/.test(normalizedTitle);
    const balanceCellCents =
      balanceCol >= 0 ? parseCsvAmountCents(cells[balanceCol] ?? '') : null;
    if (date && isValidCalendarDate(date)) {
      if (balanceCellCents !== null && !normalizedTitle.includes('anterior')) {
        balanceCandidates.push({
          date,
          index: i,
          amountCents: balanceCellCents,
          source: explicitFinal ? 'csv-balance-row' : 'csv-balance-column',
          explicitFinal,
        });
      } else if (explicitFinal && cents !== null) {
        // Linha "Saldo final" com o valor na coluna de valor.
        balanceCandidates.push({
          date,
          index: i,
          amountCents: cents,
          source: 'csv-balance-row',
          explicitFinal,
        });
      }
    }
    if (!date || cents === null) {
      skipped++;
      continue;
    }
    const entry = toEntry(date, title, cents);
    if (entry) entries.push(entry);
    else skipped++;
  }

  return {
    format: 'csv',
    entries,
    skipped,
    statementBalance: pickCsvStatementBalance(
      balanceCandidates,
      entries,
      lines,
      headerIndex,
      delimiter
    ),
  };
}

function pickCsvStatementBalance(
  candidates: Array<{
    date: string;
    index: number;
    amountCents: number;
    source: StatementBalance['source'];
    explicitFinal: boolean;
  }>,
  entries: StatementEntry[],
  lines: string[],
  headerIndex: number,
  delimiter: string
): StatementBalance | undefined {
  if (candidates.length > 0) {
    const explicit = candidates.filter((c) => c.explicitFinal);
    const pool = explicit.length > 0 ? explicit : candidates;
    // pool não é vazio aqui; '' é menor que qualquer data ISO, então o
    // máximo é o mesmo de partir de pool[0].date.
    const latestDate = pool.reduce(
      (max, c) => (c.date > max ? c.date : max),
      pool[0]?.date ?? ''
    );
    const sameDay = pool.filter((c) => c.date === latestDate);
    // No mesmo dia, o saldo final é o da última linha em extrato crescente
    // e o da primeira em extrato decrescente.
    const firstEntry = entries[0];
    const lastEntry = entries[entries.length - 1];
    const descending =
      entries.length > 1 &&
      firstEntry !== undefined &&
      lastEntry !== undefined &&
      firstEntry.date > lastEntry.date;
    const chosen = descending
      ? sameDay.reduce((a, b) => (b.index < a.index ? b : a))
      : sameDay.reduce((a, b) => (b.index > a.index ? b : a));
    return {
      amountCents: chosen.amountCents,
      date: chosen.date,
      source: chosen.source,
    };
  }

  // Metadados antes do cabeçalho, ex.: "Saldo atual;2.130,78".
  const metaEnd = headerIndex >= 0 ? headerIndex : Math.min(lines.length, 5);
  for (let i = 0; i < metaEnd; i++) {
    const normalized = normalizeHeader(lines[i] ?? '');
    if (!/saldo (final|atual|disponivel|em conta)/.test(normalized)) continue;
    const cells = splitCsvLine(lines[i] ?? '', delimiter);
    for (let c = cells.length - 1; c >= 0; c--) {
      const cents = parseCsvAmountCents(cells[c] ?? '');
      if (cents !== null && /\d/.test(cells[c] ?? '')) {
        return { amountCents: cents, source: 'csv-balance-row' };
      }
    }
  }
  return undefined;
}

/** Detects OFX vs CSV by content and parses accordingly. */
export function parseStatement(content: string): ParsedStatement {
  // Defesa além do teto de arquivo do modal: bytes UTF-8 são sempre
  // >= nº de code units, então texto acima do teto veio de arquivo
  // acima do teto (ex.: uma linha única gigante, sem quebra).
  if (content.length > MAX_STATEMENT_FILE_BYTES) {
    throw new StatementImportTooLargeError(
      STATEMENT_FILE_TOO_LARGE_MESSAGE
    );
  }
  if (/<OFX>|<STMTTRN>|OFXHEADER/i.test(content)) return parseOfx(content);
  return parseCsv(content);
}

/* ---------------------------- Duplicates ---------------------------- */

export function statementEntryKey(entry: {
  date: string;
  type: string;
  amountCents: number;
  title: string;
}): string {
  const title = entry.title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return `${entry.date}|${entry.type}|${entry.amountCents}|${title}`;
}

/**
 * Marks entries that already exist among the user's transactions for the
 * chosen destination, or that repeat inside the file itself.
 */
/**
 * Marker kept in the transaction notes for compatibility with records
 * imported before Transaction.externalId existed; new imports send the
 * FITID in the dedicated field and keep the note as a human-readable
 * trace. Dedup reads the field first, then the legacy note.
 */
export const EXTERNAL_ID_NOTE_PREFIX = 'FITID:';

export function externalIdFromNotes(notes?: string): string | undefined {
  if (!notes) return undefined;
  const match = notes.match(/FITID:([^\s·]+)/);
  return match?.[1];
}

export function markDuplicates(
  entries: StatementEntry[],
  existing: Transaction[],
  destination: { accountId?: string; cardId?: string }
): boolean[] {
  const seenKeys = new Set<string>();
  const seenExternalIds = new Set<string>();
  for (const tx of existing) {
    const sameDestination = destination.cardId
      ? tx.cardId === destination.cardId
      : !tx.cardId && tx.accountId === destination.accountId;
    if (!sameDestination) continue;
    seenKeys.add(statementEntryKey(tx));
    const externalId = tx.externalId ?? externalIdFromNotes(tx.notes);
    if (externalId) seenExternalIds.add(externalId);
  }
  return entries.map((entry) => {
    // A known FITID is definitive: same bank id = same transaction, even if
    // the title changed; a new FITID is a new transaction even when another
    // purchase has the same date/value/title (e.g. two bus fares).
    if (entry.externalId) {
      if (seenExternalIds.has(entry.externalId)) return true;
      seenExternalIds.add(entry.externalId);
      // Still record the content key so a later row without FITID that
      // repeats this one inside the file is flagged.
      seenKeys.add(statementEntryKey(entry));
      return false;
    }
    const key = statementEntryKey(entry);
    if (seenKeys.has(key)) return true;
    seenKeys.add(key);
    return false;
  });
}

/* ------------------------- Conferência de saldo ------------------------- */

export interface BalanceReconciliation {
  /** Saldo atual da conta no app. */
  currentCents: number;
  /** Líquido dos lançamentos selecionados para importar. */
  netSelectedCents: number;
  /** Saldo da conta no app depois de importar os selecionados. */
  resultingCents: number;
  /** Saldo informado pelo banco/extrato, ou null sem conferência. */
  statementCents: number | null;
  /** resulting - statement; null sem conferência. */
  differenceCents: number | null;
  /** true/false quando há saldo do banco; null sem conferência. */
  matches: boolean | null;
}

/**
 * Confere se importar os selecionados faz o saldo do app bater com o
 * saldo do banco. Duplicados desmarcados ficam fora do total (não serão
 * importados); um duplicado marcado manualmente entra, porque ele de
 * fato será lançado e mexe no saldo.
 */
export function reconcileStatementBalance(input: {
  currentBalanceCents: number;
  rows: Array<{
    selected: boolean;
    duplicate: boolean;
    entry: Pick<StatementEntry, 'type' | 'amountCents'>;
  }>;
  statementBalanceCents: number | null;
}): BalanceReconciliation {
  let netSelectedCents = 0;
  for (const row of input.rows) {
    if (!row.selected) continue;
    netSelectedCents +=
      row.entry.type === 'income'
        ? row.entry.amountCents
        : -row.entry.amountCents;
  }
  const resultingCents = input.currentBalanceCents + netSelectedCents;
  const statementCents = input.statementBalanceCents;
  const differenceCents =
    statementCents === null ? null : resultingCents - statementCents;
  return {
    currentCents: input.currentBalanceCents,
    netSelectedCents,
    resultingCents,
    statementCents,
    differenceCents,
    matches: differenceCents === null ? null : differenceCents === 0,
  };
}

/* -------------------------------- PDF -------------------------------- */
/*
 * Parser do TEXTO extraído de um PDF de extrato (a extração em si fica em
 * pdfStatement.ts, com pdfjs sob demanda). Formatos brasileiros comuns:
 * tabela Data/Histórico/Valor/Saldo, data como cabeçalho do dia e linhas
 * "Saldo atual/final". O sinal vem, nesta ordem: sinal explícito (-, D/C),
 * diferença para o saldo anterior da própria tabela, palavras-chave.
 */

const PT_MONTHS: Record<string, number> = {
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
  jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

const PDF_AMOUNT_RE =
  // PicPay imprime o sinal antes do R$, com menos tipográfico (U+2212):
  // "−R$ 12,34" / "+R$ 12,34". Sem capturar o sinal, receita vira despesa.
  /\(?[+\u2212-]?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}\s*(?:-|D|C)?\)?/gi;

function pdfLineDate(
  line: string,
  fallbackYear: number
): { date: string; rest: string } | null {
  let match = line.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const [fullDate, day, month, year] = match ?? [];
  if (fullDate && day && month && year) {
    const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    if (isValidCalendarDate(date)) {
      return { date, rest: line.replace(fullDate, ' ') };
    }
  }
  match = line.match(
    /(\d{1,2})\s+(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s+(?:de\s+)?(\d{4}))?/i
  );
  const [fullNamed, namedDay, monthName, namedYear] = match ?? [];
  if (fullNamed && namedDay && monthName) {
    const monthNumber = PT_MONTHS[monthName.toLowerCase()];
    const yearNumber = namedYear ? Number(namedYear) : fallbackYear;
    // String(monthNumber) preserva o "undefined" se o mês sair do mapa:
    // a data reprova em isValidCalendarDate e cai pro próximo formato.
    const date = `${yearNumber}-${String(monthNumber).padStart(2, '0')}-${namedDay.padStart(2, '0')}`;
    if (isValidCalendarDate(date)) {
      return { date, rest: line.replace(fullNamed, ' ') };
    }
  }
  match = line.match(/(?:^|\s)(\d{1,2})\/(\d{1,2})(?!\d|\/)/);
  const [fullShort, shortDay, shortMonth] = match ?? [];
  if (fullShort && shortDay && shortMonth) {
    const date = `${fallbackYear}-${shortMonth.padStart(2, '0')}-${shortDay.padStart(2, '0')}`;
    if (isValidCalendarDate(date)) {
      return { date, rest: line.replace(fullShort, ' ') };
    }
  }
  return null;
}

const PDF_INCOME_WORDS =
  /(credito|recebid|deposito|salario|entrada|estorno|reembolso|rendimento|transferencia recebida|pix recebido)/;
const PDF_EXPENSE_WORDS =
  /(debito|compra|pagamento|saque|tarifa|enviad|boleto|fatura|anuidade|juros|iof)/;

export function parsePdfStatementText(text: string): ParsedStatement {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  assertStatementLineCount(lines.length);

  // Ano de referência para datas sem ano: o ano mais citado no documento.
  const years = [...text.matchAll(/\b(20\d{2})\b/g)].map((m) => Number(m[1]));
  const fallbackYear =
    (years.length
      ? years.sort((a, b) => years.filter((y) => y === b).length - years.filter((y) => y === a).length)[0]
      : undefined) ?? new Date().getFullYear();

  const entries: StatementEntry[] = [];
  let skipped = 0;
  let currentDate: string | null = null;
  let previousBalanceCents: number | null = null;
  let statementBalance: StatementBalance | undefined;

  for (const line of lines) {
    const normalized = normalizeHeader(line);
    const amounts = [...line.matchAll(PDF_AMOUNT_RE)]
      .map((m) => ({ raw: m[0], cents: parseCsvAmountCents(m[0]) }))
      .filter((a): a is { raw: string; cents: number } => a.cents !== null);

    // Linhas de saldo do banco. PicPay: "25 de dezembro 2026 Saldo ao
    // final do dia: R$ ..." (data antes, "ao" entre saldo e final).
    if (normalized.startsWith('saldo') || /\bsaldo (ao final|atual|final|disponivel|em conta|anterior|do dia)\b/.test(normalized)) {
      const cents = amounts.at(-1)?.cents ?? null;
      if (cents !== null) {
        if (normalized.includes('anterior')) {
          previousBalanceCents = cents;
        } else {
          const lineDate = pdfLineDate(line, fallbackYear);
          // Extrato em ordem decrescente traz o saldo mais recente
          // primeiro: fica o de data maior, não o último lido.
          if (
            !statementBalance ||
            (lineDate?.date ?? '') >= (statementBalance.date ?? '')
          ) {
            statementBalance = {
              amountCents: cents,
              date: lineDate?.date,
              source: 'pdf-balance',
            };
          }
          previousBalanceCents = cents;
        }
      }
      const lineDate = pdfLineDate(line, fallbackYear);
      if (lineDate) currentDate = lineDate.date;
      continue;
    }

    const lineDate = pdfLineDate(line, fallbackYear);
    if (lineDate) currentDate = lineDate.date;

    if (amounts.length === 0) continue;
    // Cabeçalhos/rodapés comuns sem lançamento.
    if (/^(data|historico|descricao|valor|saldo|extrato|periodo|agencia|conta|pagina|total)\b/.test(normalized) && !lineDate) {
      continue;
    }

    const date = lineDate?.date ?? currentDate;
    if (!date) {
      skipped++;
      continue;
    }

    // Com 2+ valores e data na linha: último é o saldo após o lançamento.
    let amount = amounts.at(-1);
    let balanceAfter: number | null = null;
    if (amounts.length >= 2 && lineDate) {
      balanceAfter = amounts.at(-1)?.cents ?? null;
      amount = amounts.at(-2);
    }
    // amounts não é vazio (continue acima); guard só prova pro TS.
    if (!amount) continue;

    let rest = lineDate ? lineDate.rest : line;
    for (const a of amounts) rest = rest.replace(a.raw, ' ');
    const title = cleanTitle(rest.replace(/R\$/g, ' '));
    if (!title || title.length < 2) {
      skipped++;
      continue;
    }

    // Sinal: explícito > diferença de saldo > palavra-chave > despesa.
    let signedCents: number;
    const rawAmount = amount.raw.trim();
    const explicitNegative =
      rawAmount.startsWith('-') || rawAmount.startsWith('\u2212') ||
      rawAmount.startsWith('(') ||
      /-\s*$/.test(rawAmount) || /\d\s*D$/i.test(rawAmount);
    const explicitPositive =
      rawAmount.startsWith('+') || /\d\s*C$/i.test(rawAmount);
    if (explicitNegative) signedCents = -Math.abs(amount.cents);
    else if (explicitPositive) signedCents = Math.abs(amount.cents);
    else if (
      balanceAfter !== null &&
      previousBalanceCents !== null &&
      Math.abs(balanceAfter - previousBalanceCents) === Math.abs(amount.cents)
    ) {
      signedCents = balanceAfter - previousBalanceCents;
    } else if (PDF_INCOME_WORDS.test(normalizeHeader(title))) {
      signedCents = Math.abs(amount.cents);
    } else if (PDF_EXPENSE_WORDS.test(normalizeHeader(title))) {
      signedCents = -Math.abs(amount.cents);
    } else {
      signedCents = amount.cents < 0 ? amount.cents : -Math.abs(amount.cents);
    }

    const entry = toEntry(date, title, signedCents);
    if (entry) entries.push(entry);
    else skipped++;

    if (balanceAfter !== null) {
      previousBalanceCents = balanceAfter;
      // Saldo da data mais recente é o final (extrato pode vir em
      // ordem decrescente, com o mais recente primeiro).
      if (
        !statementBalance ||
        (statementBalance.source === 'pdf-balance' &&
          date >= (statementBalance.date ?? ''))
      ) {
        statementBalance = {
          amountCents: balanceAfter,
          date,
          source: 'pdf-balance',
        };
      }
    }
  }

  return { format: 'pdf', entries, skipped, statementBalance };
}

/* ------------- Categoria aprendida do histórico do usuário ------------- */

/**
 * Chave do estabelecimento: título normalizado sem acento/caixa,
 * sem números e sem ruído de extrato ("COMPRA", "PIX", "PAG*").
 * "UBER *TRIP 123" e "Uber Trip" viram a mesma chave ("uber trip").
 * Só os 2 primeiros tokens significativos: sufixo de cidade/filial
 * não fragmenta o aprendizado.
 */
export function merchantKey(title: string): string {
  const noise = new Set([
    'compra', 'pagamento', 'pag', 'pix', 'ted', 'doc', 'debito',
    'credito', 'cartao', 'visa', 'mastercard', 'elo', 'amex',
    'ltda', 'sa', 'me', 'eireli', 'brasil', 'com', 'www',
  ]);
  const tokens = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .split(' ')
    .filter((token) => token.length >= 2 && !noise.has(token));
  return tokens.slice(0, 2).join(' ');
}

export interface LearnedCategory {
  category: string;
  /** Quantos lançamentos anteriores sustentam a sugestão. */
  basedOn: number;
  key: string;
}

const GENERIC_CATEGORIES = new Set(['Outros', 'Receitas']);

/**
 * Aprende com os lançamentos anteriores do próprio usuário (nada sai
 * do aparelho/servidor dele): mesma chave de estabelecimento e mesmo
 * tipo → categoria mais usada (empate: a mais recente). Categoria
 * genérica ("Outros") só vence com repetição, para não atropelar a
 * sugestão por palavra-chave com um registro preguiçoso.
 */
export function learnCategoryFromHistory(
  title: string,
  type: 'income' | 'expense',
  history: Array<Pick<Transaction, 'title' | 'type' | 'category' | 'date'>>
): LearnedCategory | null {
  const key = merchantKey(title);
  if (!key) return null;
  const counts = new Map<string, { count: number; latest: string }>();
  for (const tx of history) {
    if (tx.type !== type || merchantKey(tx.title) !== key) continue;
    const entry = counts.get(tx.category) ?? { count: 0, latest: '' };
    entry.count += 1;
    if (tx.date > entry.latest) entry.latest = tx.date;
    counts.set(tx.category, entry);
  }
  let best: LearnedCategory | null = null;
  let bestLatest = '';
  for (const [category, entry] of counts) {
    if (GENERIC_CATEGORIES.has(category) && entry.count < 2) continue;
    if (
      !best ||
      entry.count > best.basedOn ||
      (entry.count === best.basedOn && entry.latest > bestLatest)
    ) {
      best = { category, basedOn: entry.count, key };
      bestLatest = entry.latest;
    }
  }
  return best;
}
