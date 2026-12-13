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

export interface ParsedStatement {
  format: 'ofx' | 'csv';
  entries: StatementEntry[];
  skipped: number;
}

/** Decodes statement bytes, falling back to windows-1252 (common in BR OFX). */
export function decodeStatementBytes(bytes: ArrayBuffer): string {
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

export function parseOfx(content: string): ParsedStatement {
  const entries: StatementEntry[] = [];
  let skipped = 0;
  const blocks = content.split(/<STMTTRN>/i).slice(1);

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

  return { format: 'ofx', entries, skipped };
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
  if (match) {
    return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }
  match = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2})$/);
  if (match) {
    return `20${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }
  return null;
}

function parseCsvAmountCents(raw: string): number | null {
  let value = raw.replace(/[R$\s]/g, '').replace(/\u2212/g, '-').trim();
  if (!value) return null;
  let sign = 1;
  // Some banks mark debit/credit with a trailing D/C instead of a sign.
  const dcMatch = value.match(/^(.+?)([DC])$/i);
  if (dcMatch && /\d/.test(dcMatch[1])) {
    sign = dcMatch[2].toUpperCase() === 'D' ? -1 : 1;
    value = dcMatch[1];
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

  outer: for (let i = 0; i < Math.min(lines.length, 15); i++) {
    for (const candidate of [';', ',', '\t', '|']) {
      const headers = splitCsvLine(lines[i], candidate).map(normalizeHeader);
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
      if (a < 0 && credit < 0 && debit < 0) continue;

      delimiter = candidate;
      headerIndex = i;
      dateCol = d;
      amountCol = a;
      creditCol = credit;
      debitCol = debit;
      let t = -1;
      for (const keyword of TITLE_HEADERS) {
        t = headers.findIndex(
          (h, idx) =>
            idx !== d && idx !== a && idx !== credit && idx !== debit &&
            h.includes(keyword)
        );
        if (t >= 0) break;
      }
      titleCol =
        t >= 0
          ? t
          : headers.findIndex(
              (_, idx) =>
                idx !== d && idx !== a && idx !== credit && idx !== debit
            );
      break outer;
    }
  }

  if (headerIndex < 0) {
    // No header: guess the delimiter from the first data line.
    delimiter =
      [';', '\t', '|', ','].find((candidate) =>
        lines[0].includes(candidate)
      ) ?? ',';
  }

  const entries: StatementEntry[] = [];
  let skipped = 0;
  const start = headerIndex >= 0 ? headerIndex + 1 : 0;
  for (let i = start; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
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
    if (!date || cents === null) {
      skipped++;
      continue;
    }
    const entry = toEntry(date, title, cents);
    if (entry) entries.push(entry);
    else skipped++;
  }

  return { format: 'csv', entries, skipped };
}

/** Detects OFX vs CSV by content and parses accordingly. */
export function parseStatement(content: string): ParsedStatement {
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
 * Marker stored in the transaction notes so the bank's FITID survives the
 * round-trip to the server (Transaction has no externalId field yet).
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
    const externalId = externalIdFromNotes(tx.notes);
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
