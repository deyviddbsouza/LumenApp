import type { Account, CreditCard, ParsedQuickEntry, TransactionType } from '../types/lumen';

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

export const EXPENSE_CATEGORIES = [
  'Alimentação',
  'Moradia',
  'Transporte',
  'Saúde',
  'Educação',
  'Lazer',
  'Assinaturas',
  'Compras',
  'Equipamentos',
  'Serviços',
  'Cartão de Crédito',
  'Outros',
];

export const INCOME_CATEGORIES = [
  'Salário',
  'Freelance',
  'Investimentos',
  'Vendas',
  'Reembolso',
  'Receitas',
];

export const ALL_CATEGORIES = Array.from(
  new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, 'Transferência'])
);

export const CATEGORY_COLORS: Record<string, string> = {
  Alimentação: '#059669',
  Moradia: '#0F172A',
  Transporte: '#0284C7',
  Saúde: '#E11D48',
  Educação: '#7C3AED',
  Lazer: '#C2410C', /* orange-700: ícone ≥3:1 (amber-600 dava 2,86:1) */
  Assinaturas: '#6366F1',
  Compras: '#B45309',
  Equipamentos: '#475569',
  Serviços: '#0D9488',
  'Cartão de Crédito': '#334155',
  Salário: '#15803D', /* green-700: ícone ≥3:1 (green-600 dava 2,95:1) */
  Freelance: '#0284C7',
  Investimentos: '#B45309',
  Outros: '#78716C',
  Vendas: '#15803D',
  Reembolso: '#0F766E',
  Receitas: '#15803D',
  Transferência: '#7C3AED',
};

/**
 * Paleta para categorias personalizadas/desconhecidas: cor determinística
 * pelo nome (mesma categoria, mesma cor em todo o app e entre sessões),
 * em vez de todas caírem no mesmo cinza. Tons escuros o bastante para
 * ícone/fatia com contraste >= 3:1 sobre fundo claro.
 */
const CUSTOM_CATEGORY_PALETTE = [
  '#B45309', '#BE123C', '#7C3AED', '#1D4ED8', '#0F766E',
  '#15803D', '#A21CAF', '#C2410C', '#0369A1', '#4D7C0F',
];

export function getCategoryColor(category: string): string {
  const known = CATEGORY_COLORS[category];
  if (known) return known;
  let hash = 0;
  for (const ch of category.trim().toLocaleLowerCase('pt-BR')) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return CUSTOM_CATEGORY_PALETTE[hash % CUSTOM_CATEGORY_PALETTE.length] ?? '#64748B';
}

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

export function formatPhoneBRInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatCpfCnpjInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 14);
  if (!digits) return '';
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }
  if (digits.length <= 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function formatCepInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

const PT_LOWERCASE_WORDS = new Set(['da', 'de', 'do', 'dos', 'das', 'e', 'em', 'na', 'no']);

export function formatTitleCaseBR(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && PT_LOWERCASE_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function formatCityUFOnBlur(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  // Support "São Paulo, sp", "São Paulo / sp", "São Paulo - sp", or "São Paulo sp"
  const sepMatch = cleaned.match(/^(.+?)\s*[,/\-]\s*([a-zA-Z]{2})$/);
  const [, sepCity, sepUf] = sepMatch ?? [];
  if (sepCity && sepUf) {
    return `${formatTitleCaseBR(sepCity)}, ${sepUf.toUpperCase()}`;
  }

  const spaceUfMatch = cleaned.match(/^(.+?)\s+([a-zA-Z]{2})$/);
  const [, spaceCity, spaceUf] = spaceUfMatch ?? [];
  if (spaceCity && spaceUf && spaceCity.length >= 2) {
    return `${formatTitleCaseBR(spaceCity)}, ${spaceUf.toUpperCase()}`;
  }

  return formatTitleCaseBR(cleaned);
}

export function formatCustomFieldValueLive(label: string, raw: string): string {
  const lowerLabel = label.toLowerCase();
  if (
    lowerLabel.includes('telefone') ||
    lowerLabel.includes('whatsapp') ||
    lowerLabel.includes('celular') ||
    lowerLabel.includes('contato')
  ) {
    // Allow letters if user writes a person's name + number, otherwise format pure phone digits
    if (!/[a-zA-Z]/.test(raw)) {
      return formatPhoneBRInput(raw);
    }
    return raw;
  }
  if (lowerLabel.includes('cpf') || lowerLabel.includes('cnpj')) {
    return formatCpfCnpjInput(raw);
  }
  if (lowerLabel.includes('cep')) {
    return formatCepInput(raw);
  }
  return raw;
}

export function getCustomFieldPlaceholder(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes('cpf') || lower.includes('cnpj')) {
    return '000.000.000-00';
  }
  if (
    lower.includes('telefone') ||
    lower.includes('whatsapp') ||
    lower.includes('celular') ||
    lower.includes('contato')
  ) {
    return '(11) 99999-9999';
  }
  if (lower.includes('cep')) {
    return '00000-000';
  }
  if (lower.includes('pix')) {
    return 'CPF, e-mail, celular ou aleatória';
  }
  if (lower.includes('banco')) {
    return 'Ex: Itaú, Nubank, Bradesco';
  }
  if (lower.includes('objetivo')) {
    return 'Ex: Reserva de R$ 50.000,00';
  }
  return 'Conteúdo / Valor';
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

export function formatDateBR(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
  })
    .format(date)
    .replace('.', '');
}

export function formatFullDateBR(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  if (!year || !month || !day) return isoDate;
  const date = new Date(year, month - 1, day);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  // Default NaN: entrada malformada segue gerando "NaN-NaN", como com undefined.
  const [y = NaN, m = NaN] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const dt = new Date(y, m - 1, 1);
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(dt);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function addDaysISO(baseIso: string, days: number): string {
  const [y = NaN, m = NaN, d = NaN] = baseIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  { category: 'Alimentação', keywords: ['almoço', 'almoco', 'jantar', 'ifood', 'restaurante', 'padaria', 'café', 'cafe', 'mercado', 'supermercado', 'lanche', 'pizza'] },
  { category: 'Transporte', keywords: ['uber', '99', 'combustível', 'combustivel', 'gasolina', 'estacionamento', 'metrô', 'metro', 'passagem', 'pedágio'] },
  { category: 'Assinaturas', keywords: ['netflix', 'spotify', 'icloud', 'youtube', 'prime', 'chatgpt', 'claude', 'adobe', 'assinatura', 'mensal'] },
  { category: 'Moradia', keywords: ['aluguel', 'condomínio', 'condominio', 'luz', 'energia', 'água', 'agua', 'internet', 'fibra', 'gás'] },
  { category: 'Saúde', keywords: ['farmácia', 'farmacia', 'academia', 'consulta', 'médico', 'exame', 'plano'] },
  { category: 'Equipamentos', keywords: ['notebook', 'iphone', 'macbook', 'monitor', 'teclado', 'setup', 'eletrônico'] },
  { category: 'Educação', keywords: ['curso', 'livro', 'faculdade', 'mentoria', 'inglês'] },
  { category: 'Salário', keywords: ['salário', 'salario', 'pagamento', 'holerite', 'pró-labore'] },
  { category: 'Freelance', keywords: ['freelance', 'freela', 'projeto', 'consultoria', 'pix recebido'] },
  { category: 'Investimentos', keywords: ['dividendo', 'rendimento', 'cdb', 'tesouro', 'aporte'] },
];

export function suggestCategory(
  title: string,
  type: 'income' | 'expense'
): string {
  const lower = title.toLowerCase();
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return entry.category;
    }
  }
  return type === 'income' ? 'Receitas' : 'Outros';
}

export function parseNaturalEntry(
  rawInput: string,
  accounts: Account[],
  cards: CreditCard[]
): ParsedQuickEntry | null {
  const trimmed = rawInput.trim();
  if (trimmed.length < 2) return null;

  const lower = trimmed.toLowerCase();

  // Find every numeric candidate, then pick the monetary one. Numbers that
  // are clearly not the amount are ignored: the day in "dia 10", the count
  // in "3x de 500", and brand numbers glued to a name ("99 corrida 25" —
  // the value is the last monetary number, not the first).
  const amountRegex =
    /([+-]?\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?)/gi;
  const candidates = [...trimmed.matchAll(amountRegex)].filter((match) => {
    const start = match.index ?? 0;
    const before = lower.slice(Math.max(0, start - 12), start);
    const after = lower.slice(start + match[0].length, start + match[0].length + 4);
    if (/\bdia\s*$/.test(before)) return false; // "dia 10 aluguel 1500"
    if (/^\s*x\b/.test(after)) return false; // installment count "3x"
    return true;
  });
  if (candidates.length === 0) return null;

  // Prefer an explicit monetary token (R$, sign, or cents); otherwise the
  // last number is the value in PT-BR quick entries ("99 corrida 25",
  // "notebook 3x de 500", "aluguel 1500 dia 10" is handled by the dia rule).
  const explicit = candidates.filter((m) => /r\$|[+-]|,\d|\.\d{2}\b/i.test(m[0]));
  const amountMatch =
    explicit.length > 0
      ? explicit[explicit.length - 1]
      : candidates[candidates.length - 1];

  if (!amountMatch) return null;
  const [rawToken, , integerRaw, decimalRaw] = amountMatch;
  if (!rawToken || !integerRaw) return null;
  const integerPart = integerRaw.replace(/\./g, '');
  const decimalPart = (decimalRaw ?? '00').padEnd(2, '0');
  const amountCents = Number(integerPart) * 100 + Number(decimalPart);
  if (!Number.isFinite(amountCents) || amountCents <= 0) return null;

  const installmentMatch = lower.match(/(?:em\s+)?(\d{1,2})\s*x\b/);
  const installmentTotal = installmentMatch
    ? Math.min(36, Math.max(2, Number(installmentMatch[1])))
    : undefined;

  const isRecurring = /\b(mensal|todo mês|todo mes|recorrente|assinatura)\b/.test(lower);

  let type: TransactionType = 'expense';
  if (
    rawToken.trim().startsWith('+') ||
    /\b(salário|salario|recebi|freelance|freela|dividendo|rendimento|reembolso|pix recebido)\b/.test(
      lower
    )
  ) {
    type = 'income';
  }

  const category = suggestCategory(trimmed, type);

  let matchedCard: CreditCard | undefined;
  for (const card of cards) {
    const tokens = [card.name.toLowerCase(), card.issuer.toLowerCase()];
    if (
      tokens.some(
        (t) =>
          t.length > 0 &&
          (lower.includes(t) ||
            t.split(' ').some((w) => w.length > 2 && lower.includes(w)))
      )
    ) {
      matchedCard = card;
      break;
    }
  }

  let matchedAccount = accounts[0];
  for (const acc of accounts) {
    const tokens = [acc.name.toLowerCase(), acc.institution.toLowerCase()];
    if (
      tokens.some(
        (t) =>
          t.length > 0 &&
          (lower.includes(t) ||
            t.split(' ').some((w) => w.length > 2 && lower.includes(w)))
      )
    ) {
      matchedAccount = acc;
      break;
    }
  }

  const amountStart = amountMatch.index ?? 0;
  let title = (
    trimmed.slice(0, amountStart) +
    ' ' +
    trimmed.slice(amountStart + rawToken.length)
  )
    .replace(/(?:em\s+)?\d{1,2}\s*x\b/gi, '')
    .replace(/\b(no|na|em|via|pelo|pela|dia\s+\d{1,2}|mensal|recorrente)\b/gi, ' ')
    .replace(/\s+de\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (matchedCard) {
    for (const w of [...matchedCard.name.split(' '), matchedCard.issuer]) {
      if (w.length > 2) {
        title = title.replace(new RegExp(`\\b${w}\\b`, 'gi'), '').trim();
      }
    }
  } else if (matchedAccount) {
    for (const w of [...matchedAccount.name.split(' '), matchedAccount.institution]) {
      if (w.length > 2) {
        title = title.replace(new RegExp(`\\b${w}\\b`, 'gi'), '').trim();
      }
    }
  }

  title = title.replace(/\s+/g, ' ').trim();
  if (!title) {
    title = category;
  } else {
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }

  return {
    title,
    amountCents,
    type,
    category,
    accountId: matchedAccount?.id ?? '',
    cardId: type === 'expense' ? matchedCard?.id : undefined,
    installmentTotal,
    isRecurring,
  };
}
