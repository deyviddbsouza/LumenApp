// Formatação e leitura de valores em BRL (centavos <-> texto).

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const brlCompactFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  notation: 'compact',
  maximumFractionDigits: 1,
});

export function formatBRL(cents: number, showSign = false): string {
  const value = cents / 100;
  const formatted = brlFormatter.format(Math.abs(value));
  if (cents < 0) return `-${formatted}`;
  if (showSign && cents > 0) return `+${formatted}`;
  return formatted;
}

export function formatCompactBRL(cents: number): string {
  return brlCompactFormatter.format(cents / 100);
}

export function formatCentsToInput(cents: number): string {
  const isNeg = cents < 0;
  const abs = Math.abs(cents);
  const intPart = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const decPart = String(abs % 100).padStart(2, '0');
  return `${isNeg ? '-' : ''}${intPart},${decPart}`;
}

export function formatCurrencyInputLive(
  raw: string,
  options?: { allowNegative?: boolean }
): string {
  const allowNegative = Boolean(options?.allowNegative);
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const hasMinus = allowNegative && trimmed.includes('-');
  const digits = trimmed.replace(/\D/g, '').slice(0, 13);

  if (!digits) {
    return hasMinus ? '-' : '';
  }

  const cents = Number(digits);
  if (!Number.isFinite(cents)) return '';
  if (cents === 0 && digits.length >= 2) {
    return hasMinus ? '-' : '';
  }
  const formatted = formatCentsToInput(cents);
  return hasMinus ? `-${formatted}` : formatted;
}

export function parseBRLInputToCents(raw: string): number | null {
  const cleaned = raw.replace(/[R$\s]/g, '').trim();
  if (!cleaned || cleaned === '-') return null;
  if (!/^-?[\d.,]+$/.test(cleaned)) return null;

  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  let normalized: string;

  if (unsigned.includes(',')) {
    // Brazilian format: dots are thousand separators, comma is decimal.
    // "1.250,90" -> 1250.90 ; "12,5" -> 12.5
    normalized = unsigned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(unsigned)) {
    // Thousand separators without cents: "1.250" is R$ 1.250,00 (not 1,25),
    // "1.250.000" is R$ 1.250.000,00.
    normalized = unsigned.replace(/\./g, '');
  } else {
    // US decimal point or plain integer: "1250.90", "500", "1.25"
    normalized = unsigned;
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) return null;
  const cents = Math.round(num * 100);
  return negative ? -cents : cents;
}
