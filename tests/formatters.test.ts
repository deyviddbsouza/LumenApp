import { describe, expect, test } from 'bun:test';
import {
  addDaysISO,
  formatBRL,
  formatCentsToInput,
  formatCurrencyInputLive,
  parseBRLInputToCents,
  parseNaturalEntry,
  shiftMonthKey,
} from '../src/utils/formatters';
import type { Account, CreditCard } from '../src/types/lumen';

const account: Account = {
  id: 'acc-1',
  name: 'Conta principal',
  institution: 'Nubank',
  kind: 'checking',
  initialBalanceCents: 0,
};

const card: CreditCard = {
  id: 'card-1',
  name: 'Ultravioleta',
  issuer: 'Nubank',
  lastFour: '4821',
  limitCents: 1_500_000,
  closingDay: 28,
  dueDay: 5,
  network: 'Mastercard',
};

describe('parseBRLInputToCents', () => {
  test('interpreta formato brasileiro com milhar e centavos', () => {
    expect(parseBRLInputToCents('1.250,90')).toBe(125_090);
    expect(parseBRLInputToCents('R$ 185,40')).toBe(18_540);
    expect(parseBRLInputToCents('0,99')).toBe(99);
  });

  test('interpreta formato com ponto decimal', () => {
    expect(parseBRLInputToCents('1250.90')).toBe(125_090);
    expect(parseBRLInputToCents('500')).toBe(50_000);
  });

  test('milhar sem centavos não vira centavos (regressão)', () => {
    expect(parseBRLInputToCents('1.250')).toBe(125_000);
    expect(parseBRLInputToCents('1.250.000')).toBe(125_000_000);
    expect(parseBRLInputToCents('-1.250')).toBe(-125_000);
    expect(parseBRLInputToCents('12,5')).toBe(1_250);
  });

  test('retorna null para entrada inválida ou vazia', () => {
    expect(parseBRLInputToCents('')).toBeNull();
    expect(parseBRLInputToCents('-')).toBeNull();
    expect(parseBRLInputToCents('abc')).toBeNull();
  });
});

describe('formatCentsToInput / formatCurrencyInputLive', () => {
  test('formata centavos como moeda brasileira editável', () => {
    expect(formatCentsToInput(125_090)).toBe('1.250,90');
    expect(formatCentsToInput(99)).toBe('0,99');
    expect(formatCentsToInput(-5_000)).toBe('-50,00');
  });

  test('formata enquanto digita a partir dos dígitos', () => {
    expect(formatCurrencyInputLive('18540')).toBe('185,40');
    expect(formatCurrencyInputLive('')).toBe('');
    expect(formatCurrencyInputLive('-18540', { allowNegative: true })).toBe(
      '-185,40'
    );
  });
});

describe('formatBRL', () => {
  test('formata positivo, negativo e com sinal', () => {
    const normalize = (s: string) => s.replace(/\u00a0/g, ' ');
    expect(normalize(formatBRL(125_090))).toBe('R$ 1.250,90');
    expect(normalize(formatBRL(-5_000))).toBe('-R$ 50,00');
    expect(normalize(formatBRL(5_000, true))).toBe('+R$ 50,00');
    expect(normalize(formatBRL(0, true))).toBe('R$ 0,00');
  });
});

describe('datas e meses', () => {
  test('shiftMonthKey atravessa o ano nos dois sentidos', () => {
    expect(shiftMonthKey('2026-12', 1)).toBe('2027-01');
    expect(shiftMonthKey('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthKey('2026-06', 12)).toBe('2027-06');
  });

  test('addDaysISO respeita virada de mês e ano bissexto', () => {
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysISO('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDaysISO('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('parseNaturalEntry (lançamento rápido)', () => {
  test('interpreta despesa com categoria automática', () => {
    const entry = parseNaturalEntry('Mercado 185,40', [account], [card]);
    expect(entry?.type).toBe('expense');
    expect(entry?.amountCents).toBe(18_540);
    expect(entry?.category).toBe('Alimentação');
    expect(entry?.accountId).toBe(account.id);
  });

  test('interpreta receita com sinal de mais', () => {
    const entry = parseNaturalEntry('Salário +5400', [account], []);
    expect(entry?.type).toBe('income');
    expect(entry?.amountCents).toBe(540_000);
    expect(entry?.category).toBe('Salário');
  });

  test('detecta parcelamento e cartão pelo nome', () => {
    const entry = parseNaturalEntry(
      'Notebook 3600 em 12x no Ultravioleta',
      [account],
      [card]
    );
    expect(entry?.amountCents).toBe(360_000);
    expect(entry?.installmentTotal).toBe(12);
    expect(entry?.cardId).toBe(card.id);
    expect(entry?.category).toBe('Equipamentos');
  });

  test('não corta valores de quatro dígitos sem separador de milhar', () => {
    // Regressão: "5400" era interpretado como R$ 540,00.
    expect(parseNaturalEntry('Aluguel 2200', [account], [])?.amountCents).toBe(
      220_000
    );
    expect(
      parseNaturalEntry('Mercado 1.250,90', [account], [])?.amountCents
    ).toBe(125_090);
  });

  test('não pega o dia como valor', () => {
    const entry = parseNaturalEntry('dia 10 aluguel 1500', [account], []);
    expect(entry?.amountCents).toBe(150_000);
    expect(entry?.title).toBe('Aluguel');
    expect(entry?.category).toBe('Moradia');
  });

  test('Nx de V usa V como valor da parcela', () => {
    const entry = parseNaturalEntry('notebook 3x de 500', [account], []);
    expect(entry?.amountCents).toBe(50_000);
    expect(entry?.installmentTotal).toBe(3);
    expect(entry?.title).toBe('Notebook');
  });

  test('número da marca não é o valor quando há outro número', () => {
    const entry = parseNaturalEntry('99 corrida 25', [account], []);
    expect(entry?.amountCents).toBe(2_500);
    expect(entry?.title).toBe('99 corrida');
    expect(entry?.category).toBe('Transporte');
  });

  test('unidade por extenso: centavo vale 1/100 do real', () => {
    // Regressão: "Passei 1 centavo" virava R$ 1,00 e título "Passei centavo".
    const um = parseNaturalEntry('Passei 1 centavo', [account], []);
    expect(um?.amountCents).toBe(1);
    expect(um?.title).toBe('Passei');
    expect(um?.type).toBe('expense');

    const cinquenta = parseNaturalEntry('50 centavos de troco', [account], []);
    expect(cinquenta?.amountCents).toBe(50);
    expect(cinquenta?.title).toBe('Troco');

    expect(parseNaturalEntry('100 centavos', [account], [])?.amountCents).toBe(100);
    expect(parseNaturalEntry('0 centavos', [account], [])).toBeNull();
  });

  test('unidade por extenso: real/reais vale o valor cheio, sem resíduo no título', () => {
    const entry = parseNaturalEntry('paguei 2 reais', [account], []);
    expect(entry?.amountCents).toBe(200);
    expect(entry?.title).toBe('Paguei');
    expect(parseNaturalEntry('paguei 1 real de taxa', [account], [])?.title).toBe(
      'Paguei taxa'
    );
  });

  test('composição "X reais e Y centavos" soma as duas partes', () => {
    expect(
      parseNaturalEntry('1 real e 50 centavos', [account], [])?.amountCents
    ).toBe(150);
    const entry = parseNaturalEntry('troco 2 reais e 5 centavos', [account], []);
    expect(entry?.amountCents).toBe(205);
    expect(entry?.title).toBe('Troco');
  });

  test('casos vizinhos sem unidade continuam iguais', () => {
    const recebi = parseNaturalEntry('recebi 100', [account], []);
    expect(recebi?.amountCents).toBe(10_000);
    expect(recebi?.type).toBe('income');

    const sinal = parseNaturalEntry('+5400', [account], []);
    expect(sinal?.amountCents).toBe(540_000);
    expect(sinal?.type).toBe('income');

    expect(parseNaturalEntry('1,50', [account], [])?.amountCents).toBe(150);
  });

  test('"mil" sozinho e como multiplicador', () => {
    expect(parseNaturalEntry('mil', [account], [])?.amountCents).toBe(100_000);
    const recebi = parseNaturalEntry('recebi mil', [account], []);
    expect(recebi?.amountCents).toBe(100_000);
    expect(recebi?.type).toBe('income');
    expect(recebi?.title).toBe('Recebi');
    expect(parseNaturalEntry('paguei 2 mil', [account], [])?.amountCents).toBe(
      200_000
    );
    expect(parseNaturalEntry('mil e 500', [account], [])?.amountCents).toBe(
      150_000
    );
    // Quantidade não vira valor quando há outro número.
    expect(parseNaturalEntry('2 mil folhas 25', [account], [])?.amountCents).toBe(
      2_500
    );
    // Número por extenso não é interpretado pela metade.
    expect(parseNaturalEntry('dois mil', [account], [])).toBeNull();
    expect(parseNaturalEntry('cinquenta centavos', [account], [])).toBeNull();
  });

  test('retorna null sem valor ou texto curto demais', () => {
    expect(parseNaturalEntry('mercado', [account], [])).toBeNull();
    expect(parseNaturalEntry('x', [account], [])).toBeNull();
  });
});
