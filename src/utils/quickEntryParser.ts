// Parser do lançamento rápido em linguagem natural (valor, data, conta/cartão,
// parcelas, recorrência). Separado de formatters.ts sem mudança de comportamento.
import type { Account, CreditCard, ParsedQuickEntry, TransactionType } from '../types/lumen.ts';
import { suggestCategory } from './categoryCatalog.ts';
import { escapeRegExp, stripAccentsKeepLength } from './textNormalize.ts';
import { formatFullDateBR, getTodayISO } from './dateFormat.ts';

interface TextSpan {
  start: number;
  end: number;
}

const MONTH_NAMES: Record<string, number> = {
  janeiro: 1, jan: 1, fevereiro: 2, fev: 2, março: 3, marco: 3, mar: 3,
  abril: 4, abr: 4, maio: 5, mai: 5, junho: 6, jun: 6, julho: 7, jul: 7,
  agosto: 8, ago: 8, setembro: 9, set: 9, outubro: 10, out: 10,
  novembro: 11, nov: 11, dezembro: 12, dez: 12,
};

const WEEKDAYS: Record<string, number> = {
  domingo: 0, segunda: 1, terça: 2, terca: 2, quarta: 3, quinta: 4,
  sexta: 5, sábado: 6, sabado: 6,
};

const isoOf = (dt: Date) =>
  `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;

const dateOfISO = (iso: string) => {
  const [y = NaN, m = NaN, d = NaN] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};

const isRealDate = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
};

export function parseNaturalEntry(
  rawInput: string,
  accounts: Account[],
  cards: CreditCard[],
  options?: { today?: string }
): ParsedQuickEntry | null {
  const trimmed = rawInput.trim();
  if (trimmed.length < 2) return null;

  const lower = trimmed.toLowerCase();
  const plain = stripAccentsKeepLength(lower);
  const todayISO =
    options?.today && /^\d{4}-\d{2}-\d{2}$/.test(options.today)
      ? options.today
      : getTodayISO();
  const today = dateOfISO(todayISO);

  const removeSpans: TextSpan[] = [];
  const reservedSpans: TextSpan[] = [];
  let warning: string | undefined;
  const reserve = (span: TextSpan, remove = true) => {
    reservedSpans.push(span);
    if (remove) removeSpans.push(span);
  };
  const inReservedSpan = (start: number) =>
    reservedSpans.some((span) => start >= span.start && start < span.end);

  // ---------- Data ----------
  let entryDate = todayISO;
  let dateRelativeLabel: string | undefined;
  let dateFound = false;
  const setDate = (dt: Date, span: TextSpan, relative?: string) => {
    entryDate = isoOf(dt);
    dateRelativeLabel = relative;
    dateFound = true;
    reserve(span);
  };
  const invalidDate = (span: TextSpan) => {
    dateFound = true;
    warning ??= 'Data inválida — confira o dia e o mês.';
    reserve(span);
  };

  // dd/mm[/aaaa]
  const slashDate = lower.match(
    /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/
  );
  // d de mês [de aaaa]
  const longDate = plain.match(
    /(?<![\d])(?:dia\s+)?(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\b(?:\s+de\s+(\d{4}))?/
  );
  // dia d
  const dayOnly = lower.match(/\bdia\s+(\d{1,2})\b/);

  if (slashDate?.index !== undefined) {
    const [raw, dRaw, mRaw, yRaw] = slashDate;
    const span = { start: slashDate.index, end: slashDate.index + raw.length };
    const day = Number(dRaw);
    const month = Number(mRaw);
    if (yRaw) {
      const year = yRaw.length === 2 ? 2000 + Number(yRaw) : Number(yRaw);
      if (isRealDate(year, month, day)) setDate(new Date(year, month - 1, day), span);
      else invalidDate(span);
    } else if (!isRealDate(today.getFullYear(), month, day)) {
      invalidDate(span);
    } else {
      // Sem ano: escolhe o ano que deixa a data mais perto de hoje
      // ("28/12" em janeiro é o dezembro passado, não o próximo).
      let dt = new Date(today.getFullYear(), month - 1, day);
      const diffDays = (dt.getTime() - today.getTime()) / 86_400_000;
      if (diffDays > 183) dt = new Date(today.getFullYear() - 1, month - 1, day);
      else if (diffDays < -183) dt = new Date(today.getFullYear() + 1, month - 1, day);
      setDate(dt, span);
    }
  } else if (longDate?.index !== undefined) {
    const [raw, dRaw, monthName, yRaw] = longDate;
    const span = { start: longDate.index, end: longDate.index + raw.length };
    const day = Number(dRaw);
    const month = monthName ? MONTH_NAMES[monthName] : undefined;
    if (!month) {
      invalidDate(span);
    } else if (yRaw) {
      const year = Number(yRaw);
      if (isRealDate(year, month, day)) setDate(new Date(year, month - 1, day), span);
      else invalidDate(span);
    } else if (!isRealDate(today.getFullYear(), month, day)) {
      invalidDate(span);
    } else {
      let dt = new Date(today.getFullYear(), month - 1, day);
      const diffDays = (dt.getTime() - today.getTime()) / 86_400_000;
      if (diffDays > 183) dt = new Date(today.getFullYear() - 1, month - 1, day);
      else if (diffDays < -183) dt = new Date(today.getFullYear() + 1, month - 1, day);
      setDate(dt, span);
    }
  } else if (dayOnly?.index !== undefined) {
    const [raw, dRaw] = dayOnly;
    const span = { start: dayOnly.index, end: dayOnly.index + raw.length };
    const day = Number(dRaw);
    if (isRealDate(today.getFullYear(), today.getMonth() + 1, day)) {
      setDate(new Date(today.getFullYear(), today.getMonth(), day), span);
    } else {
      invalidDate(span);
    }
  }

  if (!dateFound) {
    const relativePatterns: Array<{
      regex: RegExp;
      offsetDays?: number;
      offsetMonths?: number;
      label: string;
    }> = [
      { regex: /\bdepois de amanh[ãa](?![a-zà-ÿ])/, offsetDays: 2, label: 'depois de amanhã' },
      { regex: /\banteontem\b/, offsetDays: -2, label: 'anteontem' },
      { regex: /\bontem(?:\s+[àa]\s+(?:noite|tarde))?\b/, offsetDays: -1, label: 'ontem' },
      { regex: /\bamanh[ãa](?![a-zà-ÿ])/, offsetDays: 1, label: 'amanhã' },
      { regex: /\bhoje\b/, offsetDays: 0, label: 'hoje' },
      { regex: /\bsemana passada\b/, offsetDays: -7, label: 'semana passada' },
      { regex: /\bsemana que vem\b/, offsetDays: 7, label: 'semana que vem' },
      { regex: /\bm[êe]s passado\b/, offsetMonths: -1, label: 'mês passado' },
      { regex: /\bm[êe]s que vem\b/, offsetMonths: 1, label: 'mês que vem' },
    ];
    for (const pattern of relativePatterns) {
      const match = lower.match(pattern.regex);
      if (match?.index === undefined) continue;
      const dt = new Date(today);
      if (pattern.offsetMonths) {
        const day = dt.getDate();
        dt.setDate(1);
        dt.setMonth(dt.getMonth() + pattern.offsetMonths);
        const lastDay = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
        dt.setDate(Math.min(day, lastDay));
      } else {
        dt.setDate(dt.getDate() + (pattern.offsetDays ?? 0));
      }
      setDate(
        dt,
        { start: match.index, end: match.index + match[0].length },
        pattern.label
      );
      break;
    }
  }

  if (!dateFound) {
    // Dia da semana: "segunda passada" (mais recente, estritamente antes),
    // "próxima segunda"/"segunda que vem" (futura), "na segunda" (passada).
    const weekdayMatch = plain.match(
      /\b(?:(proxima|proximo)\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?(?:\s+(passada|passado|que vem))?\b/
    );
    if (weekdayMatch?.index !== undefined) {
      const [raw, nextWord, weekdayName, qualifier] = weekdayMatch;
      const target = weekdayName ? WEEKDAYS[weekdayName] : undefined;
      const bare = !nextWord && !qualifier;
      const precededByNa = /\b(?:na|no)\s+$/.test(
        plain.slice(0, weekdayMatch.index)
      );
      if (target !== undefined && (!bare || precededByNa)) {
        const future = Boolean(nextWord) || qualifier === 'que vem';
        let delta = (target - today.getDay() + 7) % 7;
        if (future) {
          if (delta === 0) delta = 7;
        } else {
          delta = delta === 0 ? -7 : delta - 7;
        }
        const dt = new Date(today);
        dt.setDate(dt.getDate() + delta);
        const start = precededByNa
          ? weekdayMatch.index - plain.slice(0, weekdayMatch.index).match(/\b(?:na|no)\s+$/)![0].length
          : weekdayMatch.index;
        setDate(dt, { start, end: weekdayMatch.index + raw.length });
      }
    }
  }

  // ---------- Parcelas ----------
  let installmentTotal: number | undefined;
  let installmentSpan: { start: number; end: number } | undefined;
  const installmentMatch = lower.match(
    /(?:parcelado\s+em|em)?\s*(\d{1,3})\s*(?:x\b|vezes\b|parcelas?\b)/
  );
  if (installmentMatch?.index !== undefined) {
    const total = Number(installmentMatch[1]);
    const span = {
      start: installmentMatch.index,
      end: installmentMatch.index + installmentMatch[0].length,
    };
    reserve(span);
    if (total > 60) {
      warning ??= `Parcelas acima de 60 não são aceitas (${total}x).`;
    } else if (total >= 2) {
      installmentTotal = total;
      installmentSpan = span;
    }
  }

  // ---------- Pendência / recorrência ----------
  let isPending = false;
  const pendingMatch = lower.match(
    /\b(a pagar|a receber|a vencer|vencimento|pendente)\b/
  );
  if (pendingMatch?.index !== undefined) {
    isPending = true;
    reserve({
      start: pendingMatch.index,
      end: pendingMatch.index + pendingMatch[0].length,
    });
  }

  let isRecurring = false;
  const recurringMatch = lower.match(
    /\b(todo m[êe]s|toda semana|mensal|recorrente)\b/
  );
  if (recurringMatch?.index !== undefined) {
    isRecurring = true;
    reserve({
      start: recurringMatch.index,
      end: recurringMatch.index + recurringMatch[0].length,
    });
  }
  if (/\bassinatura\b/.test(lower)) isRecurring = true;

  // ---------- Valor ----------
  interface AmountCandidate {
    start: number;
    end: number;
    amountCents: number;
    explicit: boolean;
    rawToken: string;
  }
  const candidates: AmountCandidate[] = [];
  const nominalCents = (integerRaw: string, decimalRaw?: string) =>
    Number(integerRaw.replace(/\./g, '')) * 100 +
    Number((decimalRaw ?? '00').padEnd(2, '0'));
  const NUMBER_WORDS = new Set([
    'um', 'uma', 'dois', 'duas', 'três', 'tres', 'quatro', 'cinco', 'seis',
    'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'quatorze',
    'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
    'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta',
    'oitenta', 'noventa', 'cem', 'cento', 'duzentos', 'duzentas',
    'trezentos', 'trezentas', 'quatrocentos', 'quatrocentas', 'quinhentos',
    'quinhentas', 'seiscentos', 'seiscentas', 'setecentos', 'setecentas',
    'oitocentos', 'oitocentas', 'novecentos', 'novecentas',
  ]);
  const precededByNumberWord = (start: number) => {
    const word = lower.slice(0, start).match(/([a-zà-ÿ]+)\s*$/)?.[1];
    return word !== undefined && NUMBER_WORDS.has(word);
  };

  // Composed amount: "1 real e 50 centavos" = R$ 1,50 (not R$ 50,00).
  const compositionRegex =
    /[+-]?\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:reais|real)\s+e\s+(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*centavos?\b/gi;
  for (const match of trimmed.matchAll(compositionRegex)) {
    const start = match.index ?? 0;
    if (inReservedSpan(start)) continue;
    const [, reaisInt, reaisDec, centavosInt, centavosDec] = match;
    if (!reaisInt || !centavosInt) continue;
    reserve({ start, end: start + match[0].length }, false);
    candidates.push({
      start,
      end: start + match[0].length,
      amountCents:
        nominalCents(reaisInt, reaisDec) +
        Math.round(nominalCents(centavosInt, centavosDec) / 100),
      explicit: true,
      rawToken: match[0],
    });
  }

  // "mil e 500" = R$ 1.500,00.
  const milCompositionRegex =
    /[+-]?mil\s+e\s+(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?(?:\s*(centavos?|reais|real))?\b/gi;
  for (const match of trimmed.matchAll(milCompositionRegex)) {
    const start = match.index ?? 0;
    if (inReservedSpan(start)) continue;
    const [, integerRaw, decimalRaw, unit] = match;
    if (!integerRaw) continue;
    reserve({ start, end: start + match[0].length }, false);
    if (precededByNumberWord(start)) continue;
    const rest = nominalCents(integerRaw, decimalRaw);
    candidates.push({
      start,
      end: start + match[0].length,
      amountCents: unit?.toLowerCase().startsWith('centavo')
        ? 1000 + Math.round(rest / 100)
        : 100_000 + rest,
      explicit: unit !== undefined,
      rawToken: match[0],
    });
  }

  const amountRegex =
    /([+-]?\s*(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:[.,](\d{1,2}))?)/gi;
  for (const match of trimmed.matchAll(amountRegex)) {
    const start = match.index ?? 0;
    const [rawToken, , integerRaw, decimalRaw] = match;
    if (!rawToken || !integerRaw) continue;
    const digitStart = start + rawToken.search(/\d/);
    if (inReservedSpan(digitStart)) continue;

    const unitMatch = trimmed
      .slice(start + rawToken.length)
      .match(/^\s*(centavos?|reais|real|mil(?:\s+(?:centavos?|reais|real))?)\b/i);
    const unit = unitMatch?.[1]?.toLowerCase();
    const nominal = nominalCents(integerRaw, decimalRaw);
    let amountCents = nominal;
    let explicit = /r\$|[+-]|,\d|\.\d{2}\b/i.test(rawToken);
    if (unit?.startsWith('centavo')) {
      amountCents = Math.round(nominal / 100);
      explicit = true;
    } else if (unit?.startsWith('mil')) {
      amountCents = nominal * 1000;
      if (unit.includes('centavo')) {
        amountCents = Math.round(amountCents / 100);
        explicit = true;
      } else if (unit.includes('rea')) {
        explicit = true;
      }
    } else if (unit) {
      explicit = true;
    }
    candidates.push({
      start,
      end: start + rawToken.length + (unitMatch?.[0].length ?? 0),
      amountCents,
      explicit,
      rawToken,
    });
  }

  for (const match of trimmed.matchAll(/[+-]?mil\b/gi)) {
    const start = match.index ?? 0;
    if (inReservedSpan(start)) continue;
    if (candidates.some((c) => start >= c.start && start < c.end)) continue;
    if (precededByNumberWord(start)) continue;
    const unitMatch = trimmed
      .slice(start + match[0].length)
      .match(/^\s*(centavos?|reais|real)\b/i);
    const unit = unitMatch?.[1]?.toLowerCase();
    candidates.push({
      start,
      end: start + match[0].length + (unitMatch?.[0].length ?? 0),
      amountCents: unit?.startsWith('centavo') ? 1000 : 100_000,
      explicit: unit !== undefined,
      rawToken: match[0],
    });
  }

  candidates.sort((a, b) => a.start - b.start);
  if (candidates.length === 0) return null;

  const explicit = candidates.filter((c) => c.explicit);
  const amountCandidate =
    explicit.length > 0
      ? explicit[explicit.length - 1]
      : candidates[candidates.length - 1];
  if (!amountCandidate) return null;
  const { rawToken, amountCents } = amountCandidate;
  if (!Number.isFinite(amountCents) || amountCents <= 0) return null;
  // "1 real de taxa" -> "taxa": o conector logo após o valor sai junto.
  const connectorAfterAmount = trimmed
    .slice(amountCandidate.end)
    .match(/^\s+de\s+(?=\S)/i);
  removeSpans.push({
    start: amountCandidate.start,
    end: amountCandidate.end + (connectorAfterAmount?.[0].length ?? 0),
  });

  // ---------- Conta / cartão citados ----------
  interface Mention {
    start: number;
    end: number;
    phrase: string;
  }
  const findMentions = (phrases: string[]): Mention[] => {
    const found: Mention[] = [];
    for (const phrase of phrases) {
      const needle = stripAccentsKeepLength(phrase.toLowerCase()).trim();
      if (needle.length < 3) continue;
      const regex = new RegExp(
        `(?<![a-z0-9])${escapeRegExp(needle)}(?![a-z0-9])`,
        'g'
      );
      for (const match of plain.matchAll(regex)) {
        if (match.index === undefined) continue;
        if (inReservedSpan(match.index)) continue;
        found.push({
          start: match.index,
          end: match.index + match[0].length,
          phrase,
        });
      }
    }
    // Frase mais longa primeiro; descarta menções contidas em outra.
    found.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
    return found.filter(
      (m, i) =>
        !found.some(
          (other, j) => j < i && m.start >= other.start && m.end <= other.end
        )
    );
  };
  const extendConnector = (mention: Mention): TextSpan => {
    const before = plain.slice(0, mention.start);
    const connector = before.match(
      /\b(?:no|na|em|via|pelo|pela|do|da|de|pra|para|pro)\s+$/
    );
    return {
      start: connector ? mention.start - connector[0].length : mention.start,
      end: mention.end,
    };
  };

  const accountMentions = accounts.map((acc) => ({
    account: acc,
    mentions: findMentions([acc.name, acc.institution]),
  }));
  const mentionedAccounts = accountMentions
    .filter((entry) => entry.mentions.length > 0)
    .map((entry) => ({
      account: entry.account,
      first: Math.min(...entry.mentions.map((m) => m.start)),
      mentions: entry.mentions,
    }))
    .sort((a, b) => a.first - b.first);

  const cardMentions = cards.map((card) => ({
    card,
    mentions: findMentions([card.name]),
  }));
  const genericCardMatch = plain.match(/\bcartao\b/);
  let genericCardAmbiguous = false;
  let matchedCard = cardMentions.find((entry) => entry.mentions.length > 0)?.card;
  if (!matchedCard && genericCardMatch?.index !== undefined) {
    // "no cartão Nubank": emissor logo depois da palavra cartão.
    const after = plain.slice(genericCardMatch.index);
    matchedCard = cards.find((card) =>
      new RegExp(
        `^cartao\\s+(?:de\\s+credito\\s+)?${escapeRegExp(
          stripAccentsKeepLength(card.issuer.toLowerCase())
        )}\\b`
      ).test(after)
    );
    if (!matchedCard && cards.length === 1) matchedCard = cards[0];
    if (!matchedCard && cards.length > 1) genericCardAmbiguous = true;
  }

  // ---------- Tipo ----------
  const isTransferVerb =
    /\b(transferi|transferir|transferencia|transferência)\b/.test(plain);
  const incomeVerb =
    /\b(recebi|ganhei|caiu|entrou|vendi|recebido|pix recebido)\b/.test(plain);
  const expenseVerb =
    /\b(gastei|paguei|comprei|passei|debitou|saiu)\b/.test(plain);

  let type: TransactionType = 'expense';
  if (isTransferVerb) type = 'transfer';
  else if (rawToken.trim().startsWith('+')) type = 'income';
  else if (rawToken.trim().startsWith('-')) type = 'expense';
  else if (incomeVerb && !expenseVerb) type = 'income';
  else if (
    !expenseVerb &&
    /\b(salario|freelance|freela|dividendo|rendimento|reembolso|estorno|holerite)\b/.test(
      plain
    )
  ) {
    type = 'income';
  }

  // ---------- Origem / destino ----------
  let matchedAccount = accounts[0];
  let targetAccount: Account | undefined;
  if (type === 'transfer') {
    if (mentionedAccounts.length >= 2) {
      // "do Nubank pra Caixa": ordem de citação = origem, destino.
      matchedAccount = mentionedAccounts[0]?.account;
      targetAccount = mentionedAccounts[1]?.account;
    } else if (mentionedAccounts.length === 1) {
      const only = mentionedAccounts[0];
      const mention = only?.mentions[0];
      const before = mention ? plain.slice(0, mention.start) : '';
      const isDestination = /\b(?:pra|para|pro)\s+$/.test(before);
      if (only && isDestination) {
        targetAccount = only.account;
        matchedAccount =
          accounts.find((acc) => acc.id !== only.account.id) ?? only.account;
      } else if (only) {
        matchedAccount = only.account;
      }
    }
    if (!targetAccount) {
      warning ??= 'Transferência sem destino — cite a conta de destino.';
    } else if (targetAccount.id === matchedAccount?.id) {
      warning ??= 'Origem e destino da transferência são a mesma conta.';
      targetAccount = undefined;
    }
    matchedCard = undefined;
  } else if (mentionedAccounts.length > 0) {
    matchedAccount = mentionedAccounts[0]?.account;
  }
  if (type !== 'expense') matchedCard = undefined;
  if (type === 'expense' && genericCardAmbiguous) {
    warning ??= 'Qual cartão? Cite o nome do cartão.';
  }

  // Remove citações de conta/cartão do título (com o conector junto).
  for (const entry of mentionedAccounts) {
    for (const mention of entry.mentions) {
      removeSpans.push(extendConnector(mention));
    }
  }
  for (const entry of cardMentions) {
    if (entry.card.id !== matchedCard?.id) continue;
    for (const mention of entry.mentions) {
      removeSpans.push(extendConnector(mention));
    }
  }
  if (genericCardMatch?.index !== undefined) {
    const span = extendConnector({
      start: genericCardMatch.index,
      end: genericCardMatch.index + genericCardMatch[0].length,
      phrase: 'cartão',
    });
    // Inclui o emissor citado logo depois ("cartão Nubank").
    const issuerAfter = matchedCard
      ? plain
          .slice(span.end)
          .match(
            new RegExp(
              `^\\s+(?:de\\s+credito\\s+)?${escapeRegExp(
                stripAccentsKeepLength(matchedCard.issuer.toLowerCase())
              )}\\b`
            )
          )
      : null;
    removeSpans.push({
      start: span.start,
      end: span.end + (issuerAfter?.[0].length ?? 0),
    });
  }

  // ---------- Título ----------
  const sortedSpans = [...removeSpans].sort((a, b) => a.start - b.start);
  let title = '';
  let cursor = 0;
  for (const span of sortedSpans) {
    if (span.start > cursor) title += trimmed.slice(cursor, span.start);
    title += ' ';
    cursor = Math.max(cursor, span.end);
  }
  title += trimmed.slice(cursor);
  title = title
    .replace(/\s+de\s*$/i, '')
    .replace(/^\s*de\s+/i, '')
    .replace(/^[\s\-–—,.;:]+|[\s\-–—,.;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const category =
    type === 'transfer'
      ? 'Transferência'
      : suggestCategory(title || trimmed, type);

  if (!title) {
    title = category;
  } else {
    title = title.charAt(0).toUpperCase() + title.slice(1);
  }

  // Semântica do valor parcelado: "3600 em 12x" (valor antes) é o
  // total da compra; "3x de 500" / "48x 100" (valor logo depois do
  // Nx, com ou sem "de") é o valor de cada parcela.
  let installmentAmountMode: ParsedQuickEntry['installmentAmountMode'];
  if (installmentTotal && installmentSpan) {
    const between = plain.slice(installmentSpan.end, amountCandidate.start);
    installmentAmountMode =
      amountCandidate.start >= installmentSpan.end && /^\s*(de\s*)?$/.test(between)
        ? 'installment'
        : 'total';
  }

  const isFuture = entryDate > todayISO;
  const status =
    isPending || isFuture || matchedCard ? 'pending' : 'paid';
  const dateLabel = `${dateRelativeLabel ? `${dateRelativeLabel} · ` : ''}${formatFullDateBR(entryDate)}`;

  return {
    title,
    amountCents,
    type,
    category,
    accountId: matchedAccount?.id ?? '',
    targetAccountId: targetAccount?.id,
    cardId: matchedCard?.id,
    date: entryDate,
    dateLabel,
    status,
    installmentTotal,
    installmentAmountMode,
    isRecurring,
    warning,
  };
}
