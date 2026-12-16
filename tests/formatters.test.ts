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

describe('parseNaturalEntry — datas (hoje = quarta 16/12/2026)', () => {
  const opt = { today: '2026-12-16' };
  const savings: Account = {
    id: 'acc-2',
    name: 'Poupança',
    institution: 'Caixa',
    kind: 'savings',
    initialBalanceCents: 0,
  };
  const parse = (text: string, cards: CreditCard[] = []) =>
    parseNaturalEntry(text, [account, savings], cards, opt);

  test('ontem sai do título, aparece no rótulo e salva ontem (regressão do print)', () => {
    const entry = parse('Gastei 1 centavo ontem');
    expect(entry?.amountCents).toBe(1);
    expect(entry?.title).toBe('Gastei');
    expect(entry?.date).toBe('2026-12-15');
    expect(entry?.dateLabel).toBe('ontem · 15/12/2026');
    expect(entry?.status).toBe('paid');
  });

  test('hoje, anteontem, amanhã e depois de amanhã', () => {
    expect(parse('mercado 50 hoje')?.date).toBe('2026-12-16');
    expect(parse('conta de luz 180 anteontem')?.date).toBe('2026-12-14');
    expect(parse('conta de luz 180 anteontem')?.title).toBe('Conta de luz');
    const tomorrow = parse('mercado 50 amanhã');
    expect(tomorrow?.date).toBe('2026-12-17');
    expect(tomorrow?.title).toBe('Mercado');
    // Data futura ainda não aconteceu: pendente.
    expect(tomorrow?.status).toBe('pending');
    expect(parse('mercado 50 depois de amanhã')?.date).toBe('2026-12-18');
    expect(parse('uber 25 ontem à noite')?.title).toBe('Uber');
  });

  test('sem data no texto, a data é hoje e o rótulo diz isso', () => {
    const entry = parse('Mercado 185,40');
    expect(entry?.date).toBe('2026-12-16');
    expect(entry?.dateLabel).toBe('16/12/2026');
  });

  test('"dia 10" é o dia 10 deste mês; dia futuro fica pendente', () => {
    const past = parse('aluguel 1500 dia 10');
    expect(past?.date).toBe('2026-12-10');
    expect(past?.status).toBe('paid');
    const future = parse('aluguel 1500 dia 20');
    expect(future?.date).toBe('2026-12-20');
    expect(future?.status).toBe('pending');
    expect(parse('dia 10 aluguel 1500')?.date).toBe('2026-12-10');
  });

  test('dd/mm e "d de mês" não viram valor, em nenhuma posição', () => {
    for (const text of [
      'mercado 50 10/12',
      '10/12 mercado 50',
      'mercado 50 10 de dezembro',
      'mercado 50 dia 5 de janeiro',
    ]) {
      const entry = parse(text);
      expect(entry?.amountCents).toBe(5_000);
      expect(entry?.title).toBe('Mercado');
    }
    expect(parse('mercado 50 10/12')?.date).toBe('2026-12-10');
    expect(parse('mercado 50 dia 5 de janeiro')?.date).toBe('2027-01-05');
    expect(parse('mercado 50 10/12/2025')?.date).toBe('2025-12-10');
  });

  test('semana/mês passado e dia da semana', () => {
    expect(parse('mercado 50 semana passada')?.date).toBe('2026-12-09');
    expect(parse('mercado 50 mês passado')?.date).toBe('2026-11-16');
    expect(parse('recebi 1000 segunda passada')?.date).toBe('2026-12-14');
    expect(parse('mercado 50 na segunda')?.date).toBe('2026-12-14');
    expect(parse('mercado 50 próxima sexta')?.date).toBe('2026-12-18');
    expect(parse('mercado 50 sábado que vem')?.date).toBe('2026-12-19');
    expect(parse('mercado 50 terça passada')?.title).toBe('Mercado');
  });

  test('data inválida avisa em vez de salvar hoje em silêncio', () => {
    for (const text of ['mercado 50 32/13', 'mercado 50 dia 32', 'mercado 50 31/02']) {
      const entry = parse(text);
      expect(entry?.amountCents).toBe(5_000);
      expect(entry?.warning).toContain('Data inválida');
    }
  });
});

describe('parseNaturalEntry — auditoria de tipos, parcelas e contas', () => {
  const opt = { today: '2026-12-16' };
  const savings: Account = {
    id: 'acc-2',
    name: 'Poupança',
    institution: 'Caixa',
    kind: 'savings',
    initialBalanceCents: 0,
  };
  const otherCard: CreditCard = {
    ...card,
    id: 'card-2',
    name: 'Black',
    issuer: 'Inter',
  };
  const parse = (text: string, cards: CreditCard[] = [card]) =>
    parseNaturalEntry(text, [account, savings], cards, opt);

  test('verbos de receita e despesa vencem a palavra-chave', () => {
    expect(parse('ganhei 500')?.type).toBe('income');
    expect(parse('caiu 500 pix')?.type).toBe('income');
    expect(parse('vendi bike 800')?.category).toBe('Vendas');
    // "paguei salário" é despesa, não receita de salário.
    const paidSalary = parse('paguei salário 1000');
    expect(paidSalary?.type).toBe('expense');
    expect(paidSalary?.category).not.toBe('Salário');
    // "pagamento" sozinho não transforma aluguel em receita.
    expect(parse('pagamento aluguel 1500')?.type).toBe('expense');
    expect(parse('pagamento aluguel 1500')?.category).toBe('Moradia');
  });

  test('transferência com destino, origem e sem destino', () => {
    const toSavings = parse('transferi 200 pra poupança');
    expect(toSavings?.type).toBe('transfer');
    expect(toSavings?.accountId).toBe(account.id);
    expect(toSavings?.targetAccountId).toBe(savings.id);
    expect(toSavings?.category).toBe('Transferência');

    const explicit = parse('transferi 200 da Caixa pro Nubank');
    expect(explicit?.accountId).toBe(savings.id);
    expect(explicit?.targetAccountId).toBe(account.id);

    const noDestination = parse('transferi 200');
    expect(noDestination?.type).toBe('transfer');
    expect(noDestination?.warning).toContain('sem destino');
  });

  test('parcelas: "3 vezes", "3 parcelas de" e limite de 60', () => {
    const times = parse('notebook 3600 em 3 vezes');
    expect(times?.amountCents).toBe(360_000);
    expect(times?.installmentTotal).toBe(3);
    expect(times?.title).toBe('Notebook');

    const parcels = parse('notebook 3 parcelas de 500');
    expect(parcels?.amountCents).toBe(50_000);
    expect(parcels?.installmentTotal).toBe(3);

    expect(parse('notebook parcelado em 48x 100')?.installmentTotal).toBe(48);
    const over = parse('notebook 100 em 61x');
    expect(over?.installmentTotal).toBeUndefined();
    expect(over?.warning).toContain('60');
  });

  test('pendência: a pagar, vencimento, a receber', () => {
    expect(parse('paguei 100 a pagar')?.status).toBe('pending');
    const boleto = parse('boleto 100 vencimento dia 20');
    expect(boleto?.status).toBe('pending');
    expect(boleto?.date).toBe('2026-12-20');
    expect(boleto?.title).toBe('Boleto');
    expect(parse('aluguel 1500 a vencer')?.status).toBe('pending');
    expect(parse('recebi 2000 a receber dia 15')?.status).toBe('pending');
  });

  test('conta citada pelo banco não vira cartão do mesmo banco', () => {
    const byBank = parse('mercado 50 no Nubank');
    expect(byBank?.accountId).toBe(account.id);
    expect(byBank?.cardId).toBeUndefined();
    expect(parse('mercado 50 na Caixa')?.accountId).toBe(savings.id);
    expect(parse('mercado 50 no cartão Nubank')?.cardId).toBe(card.id);
    expect(parse('mercado 50 no Ultravioleta')?.cardId).toBe(card.id);
  });

  test('"no cartão" com um cartão só usa ele; com vários, avisa', () => {
    expect(parse('comprei tênis 300 no cartão')?.cardId).toBe(card.id);
    const ambiguous = parse('comprei tênis 300 no cartão', [card, otherCard]);
    expect(ambiguous?.cardId).toBeUndefined();
    expect(ambiguous?.warning).toContain('Qual cartão');
    expect(parse('mercado 50 no cartão Black', [card, otherCard])?.cardId).toBe(
      otherCard.id
    );
    // Estorno é receita: não pede cartão.
    const refund = parse('estorno 100 no cartão', [card, otherCard]);
    expect(refund?.type).toBe('income');
    expect(refund?.warning).toBeUndefined();
  });

  test('categoria: plural e número da marca sem falso positivo', () => {
    expect(parse('2 cafés 15')?.category).toBe('Alimentação');
    expect(parse('presente 99')?.category).toBe('Outros');
    expect(parse('99 corrida 25')?.category).toBe('Transporte');
  });

  test('recorrência sai do título e fica marcada', () => {
    const sub = parse('assinatura spotify 21,90 todo mês');
    expect(sub?.isRecurring).toBe(true);
    expect(sub?.title).toBe('Assinatura spotify');
    expect(parse('netflix 39,90 mensal')?.title).toBe('Netflix');
  });
});
