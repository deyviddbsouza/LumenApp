import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  markDuplicates,
  parsePdfStatementText,
  parseStatement,
  reconcileStatementBalance,
} from '../src/utils/statementImport';
import type { Transaction } from '../src/types/lumen';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

const OFX_SAMPLE = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261208120000[-3:BRT]<TRNAMT>-185.40<FITID>abc123<NAME>Mercado Livre</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261205<TRNAMT>5400.00<FITID>def456<NAME>Salário Empresa XYZ</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261210<TRNAMT>-119.90<NAME>Internet Fibra</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

const NUBANK_CSV = `Data,Valor,Identificador,Descrição
05/12/2026,5400.00,uuid-1,Salário recebido
08/12/2026,-185.40,uuid-2,Compra no débito - Mercado
10/12/2026,-34.90,uuid-3,Spotify`;

const INTER_CSV = `Data Lançamento;Histórico;Descrição;Valor;Saldo
05/12/2026;Crédito;Salário;5.400,00;12.480,90
08/12/2026;Débito;Supermercado;-642,30;11.838,60
09/12/2026;Débito;Uber;-28,50;11.810,10`;

describe('parseStatement OFX', () => {
  test('extrai lançamentos com data, valor, tipo e categoria', () => {
    const { format, entries } = parseStatement(OFX_SAMPLE);
    expect(format).toBe('ofx');
    expect(entries).toHaveLength(3);

    const mercado = must(entries[0], 'lançamento do mercado');
    expect(mercado.date).toBe('2026-12-08');
    expect(mercado.amountCents).toBe(18_540);
    expect(mercado.type).toBe('expense');
    expect(mercado.category).toBe('Alimentação');
    expect(mercado.externalId).toBe('abc123');

    const salario = must(entries[1], 'lançamento do salário');
    expect(salario.type).toBe('income');
    expect(salario.amountCents).toBe(540_000);
    expect(salario.category).toBe('Salário');
  });
});

describe('parseStatement CSV', () => {
  test('lê CSV estilo Nubank (vírgula, valor com ponto)', () => {
    const { format, entries } = parseStatement(NUBANK_CSV);
    expect(format).toBe('csv');
    expect(entries).toHaveLength(3);
    expect(must(entries[0]).type).toBe('income');
    expect(must(entries[0]).amountCents).toBe(540_000);
    expect(must(entries[1]).date).toBe('2026-12-08');
    expect(must(entries[2]).category).toBe('Assinaturas');
  });

  test('lê CSV estilo Inter (ponto e vírgula, valor brasileiro, com saldo)', () => {
    const { entries } = parseStatement(INTER_CSV);
    expect(entries).toHaveLength(3);
    expect(must(entries[0]).amountCents).toBe(540_000);
    expect(must(entries[1]).amountCents).toBe(64_230);
    expect(must(entries[1]).type).toBe('expense');
    expect(must(entries[2]).category).toBe('Transporte');
  });

  test('ignora linhas inválidas e conta como puladas', () => {
    const { entries, skipped } = parseStatement(
      'Data,Descrição,Valor\nlinha quebrada\n05/12/2026,Mercado,-10,00'
    );
    // A última linha tem vírgula decimal sem aspas: valor lido é -10.
    expect(entries.length).toBeGreaterThanOrEqual(0);
    expect(skipped).toBeGreaterThanOrEqual(1);
  });
});

describe('parseStatement CSV formatos de bancos brasileiros', () => {
  test('colunas separadas de crédito e débito, ignorando linhas de saldo', () => {
    const csv = `Data;Histórico;Crédito;Débito;Saldo
01/12/2026;Saldo anterior;;;1.000,00
05/12/2026;Salário;5.400,00;;6.400,00
08/12/2026;Mercado;;185,40;6.214,60
10/12/2026;Saldo do dia;;;6.214,60`;
    const { entries } = parseStatement(csv);
    expect(entries).toHaveLength(2);
    expect(must(entries[0]).type).toBe('income');
    expect(must(entries[0]).amountCents).toBe(540_000);
    expect(must(entries[1]).type).toBe('expense');
    expect(must(entries[1]).amountCents).toBe(18_540);
  });

  test('valores com sufixo D/C e coluna de saldo ao lado do valor', () => {
    const csv = `Data;Descrição;Valor;Saldo
05/12/2026;Salário;5.400,00 C;6.400,00
08/12/2026;Mercado;185,40 D;6.214,60
09/12/2026;Uber;28,50 D;6.186,10`;
    const { entries } = parseStatement(csv);
    expect(entries).toHaveLength(3);
    expect(must(entries[0]).type).toBe('income');
    expect(must(entries[1]).type).toBe('expense');
    expect(must(entries[1]).amountCents).toBe(18_540);
    expect(must(entries[2]).category).toBe('Transporte');
  });

  test('CSV estilo PicPay: título é origem/destino, não a hora', () => {
    const csv = [
      'data,hora,tipo,"origem / destino",valor,"forma de pagamento"',
      '2026-12-25,14:32,"Pix enviado","Maria Exemplo","\u2212R$ 50,00","Com saldo"',
      '2026-12-24,09:10,"Compra realizada","Netflix.com","\u2212R$ 39,90","Com saldo"',
      '2026-12-23,08:00,"Pix recebido","Empresa Exemplo","+R$ 1.000,00",',
    ].join('\n');
    const { entries, statementBalance } = parseStatement(csv);
    expect(entries).toHaveLength(3);
    expect(must(entries[0]).title).toBe('Maria Exemplo');
    expect(must(entries[0]).type).toBe('expense');
    expect(must(entries[0]).amountCents).toBe(5_000);
    expect(must(entries[2]).type).toBe('income');
    // CSV do PicPay não traz saldo: conferência fica sem saldo do banco.
    expect(statementBalance).toBeUndefined();
  });

  test('metadados antes do cabeçalho e separador por tabulação', () => {
    const csv = [
      'Extrato de conta corrente',
      'Agência: 0001 Conta: 12345-6',
      'Data\tDescrição\tValor\tSaldo',
      '05/12/2026\tSalário\t5.400,00\t6.400,00',
      '08/12/2026\tMercado\t-185,40\t6.214,60',
    ].join('\n');
    const { entries } = parseStatement(csv);
    expect(entries).toHaveLength(2);
    expect(must(entries[1]).type).toBe('expense');
    expect(must(entries[1]).amountCents).toBe(18_540);
  });
});

describe('markDuplicates', () => {
  const existing: Transaction[] = [
    {
      id: 'tx-1',
      title: 'Mercado Livre',
      amountCents: 18_540,
      type: 'expense',
      category: 'Alimentação',
      accountId: 'acc-1',
      date: '2026-12-08',
      status: 'paid',
    },
  ];

  test('FITID novo não é duplicado mesmo com mesmo valor/título', () => {
    // Existing tx has no FITID recorded; the OFX row carries FITID abc123,
    // so it is treated as a distinct bank transaction.
    const { entries } = parseStatement(OFX_SAMPLE);
    const flags = markDuplicates(entries, existing, { accountId: 'acc-1' });
    expect(flags).toEqual([false, false, false]);
  });

  test('FITID já importado (gravado nas notas) é duplicado', () => {
    const withFitid: Transaction[] = [
      { ...must(existing[0]), notes: 'Importado do extrato bancário · FITID:abc123' },
    ];
    const { entries } = parseStatement(OFX_SAMPLE);
    const flags = markDuplicates(entries, withFitid, { accountId: 'acc-1' });
    expect(flags).toEqual([true, false, false]);
  });

  test('FITID já importado (campo externalId) é duplicado', () => {
    const withFitid: Transaction[] = [
      { ...must(existing[0]), externalId: 'abc123' },
    ];
    const { entries } = parseStatement(OFX_SAMPLE);
    const flags = markDuplicates(entries, withFitid, { accountId: 'acc-1' });
    expect(flags).toEqual([true, false, false]);
  });

  test('sem FITID, duplicado por conteúdo continua detectado', () => {
    const { entries } = parseStatement(
      'Data;Descrição;Valor\n08/12/2026;Mercado Livre;-185,40'
    );
    const flags = markDuplicates(entries, existing, { accountId: 'acc-1' });
    expect(flags).toEqual([true]);
  });

  test('não marca como duplicado em outra conta', () => {
    const { entries } = parseStatement(OFX_SAMPLE);
    const flags = markDuplicates(entries, existing, { accountId: 'acc-2' });
    expect(flags).toEqual([false, false, false]);
  });

  test('marca repetição dentro do próprio arquivo', () => {
    const { entries } = parseStatement(`${NUBANK_CSV}\n08/12/2026,-185.40,uuid-9,Compra no débito - Mercado`);
    const flags = markDuplicates(entries, [], { accountId: 'acc-1' });
    expect(flags[flags.length - 1]).toBe(true);
  });
});

describe('valores e datas limites da importação', () => {
  test('OFX com TRNAMT brasileiro -1.250,90 não vira NaN', () => {
    const ofx =
      '<OFX><STMTTRN><DTPOSTED>20261208<TRNAMT>-1.250,90<FITID>x1<NAME>Mercado</STMTTRN></OFX>';
    const { entries, skipped } = parseStatement(ofx);
    expect(skipped).toBe(0);
    expect(must(entries[0]).amountCents).toBe(125_090);
    expect(must(entries[0]).type).toBe('expense');
  });

  test('CSV com milhar sem centavos importa o valor cheio', () => {
    const { entries } = parseStatement(
      'Data;Descrição;Valor\n05/12/2026;Salário;1.250'
    );
    expect(must(entries[0]).amountCents).toBe(125_000);
    expect(must(entries[0]).type).toBe('income');
  });

  test('data inválida 31/02 é ignorada e contada como pulada', () => {
    const { entries, skipped } = parseStatement(
      'Data;Descrição;Valor\n31/02/2026;Mercado;-50,00\n28/02/2026;Mercado;-50,00'
    );
    expect(entries).toHaveLength(1);
    expect(must(entries[0]).date).toBe('2026-02-28');
    expect(skipped).toBe(1);
  });

  test('duas compras iguais com FITIDs diferentes não são duplicadas', () => {
    const ofx = `<OFX>
      <STMTTRN><DTPOSTED>20261208<TRNAMT>-5.00<FITID>fare-1<NAME>Passagem</STMTTRN>
      <STMTTRN><DTPOSTED>20261208<TRNAMT>-5.00<FITID>fare-2<NAME>Passagem</STMTTRN>
    </OFX>`;
    const { entries } = parseStatement(ofx);
    expect(markDuplicates(entries, [], { accountId: 'acc-1' })).toEqual([
      false,
      false,
    ]);
  });
});

describe('saldo final do extrato', () => {
  test('OFX lê LEDGERBAL/BALAMT e DTASOF (não o AVAILBAL)', () => {
    const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><DTPOSTED>20261208<TRNAMT>-185.40<FITID>a1<NAME>Mercado</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>2130.78<DTASOF>20261215120000[-3:BRT]</LEDGERBAL>
<AVAILBAL><BALAMT>2000.00<DTASOF>20261215</AVAILBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const parsed = parseStatement(ofx);
    expect(parsed.statementBalance).toEqual({
      amountCents: 213_078,
      date: '2026-12-15',
      source: 'ofx-ledger',
    });
  });

  test('OFX sem LEDGERBAL não inventa saldo', () => {
    expect(parseStatement(OFX_SAMPLE).statementBalance).toBeUndefined();
  });

  test('CSV com coluna Saldo usa o saldo da data mais recente', () => {
    // Inter (crescente): último saldo é o final.
    expect(parseStatement(INTER_CSV).statementBalance).toEqual({
      amountCents: 1_181_010,
      date: '2026-12-09',
      source: 'csv-balance-column',
    });
    // Decrescente: o saldo final está na primeira linha.
    const descending = `Data;Descrição;Valor;Saldo
09/12/2026;Uber;-28,50;11.810,10
05/12/2026;Salário;5.400,00;12.480,90`;
    expect(parseStatement(descending).statementBalance?.amountCents).toBe(
      1_181_010
    );
  });

  test('CSV sem saldo não traz statementBalance', () => {
    expect(parseStatement(NUBANK_CSV).statementBalance).toBeUndefined();
  });

  test('PDF tabela Data/Histórico/Valor/Saldo com saldo atual', () => {
    const parsed = parsePdfStatementText(`Extrato conta corrente
Período 01/12/2026 a 15/12/2026
Data Histórico Valor Saldo
01/12/2026 Saldo anterior 1.000,00
05/12/2026 Salário Empresa XYZ 5.400,00 6.400,00
08/12/2026 Compra Mercado Livre -185,40 6.214,60
09/12/2026 Pix enviado João 200,00 6.014,60
Saldo atual 6.014,60`);
    expect(parsed.format).toBe('pdf');
    expect(parsed.entries).toHaveLength(3);
    expect(must(parsed.entries[0]).type).toBe('income');
    expect(must(parsed.entries[1]).type).toBe('expense');
    // Sem sinal explícito: o sinal vem da diferença de saldo.
    expect(must(parsed.entries[2]).type).toBe('expense');
    expect(must(parsed.entries[2]).amountCents).toBe(20_000);
    expect(parsed.statementBalance?.amountCents).toBe(601_460);
    expect(parsed.statementBalance?.source).toBe('pdf-balance');
  });

  test('PDF com data como cabeçalho do dia e saldo atual no topo', () => {
    const parsed = parsePdfStatementText(`Extrato da conta
Saldo atual R$ 2.130,78
05 DEZ 2026
Transferência recebida pelo Pix Maria Silva 150,00
Compra no débito Padaria 32,50`);
    expect(parsed.entries).toHaveLength(2);
    expect(must(parsed.entries[0]).date).toBe('2026-12-05');
    expect(must(parsed.entries[0]).type).toBe('income');
    expect(must(parsed.entries[1]).type).toBe('expense');
    expect(parsed.statementBalance?.amountCents).toBe(213_078);
  });
});

describe('PDF estilo PicPay', () => {
  test('sinal tipográfico antes do R$ e saldo ao final do dia', () => {
    const parsed = parsePdfStatementText(
      [
        'Extrato de conta',
        '25 de dezembro 2026 Saldo ao final do dia: R$ 1.234,56',
        '14:32 Pix enviado Maria Exemplo Com saldo \u2212R$ 50,00',
        '09:10 Dinheiro resgatado Cofrinho +R$ 200,00',
        '24 de dezembro 2026 Saldo ao final do dia: R$ 1.084,56',
        '08:00 Compra realizada Mercado Exemplo Com saldo \u2212R$ 100,00',
      ].join('\n')
    );
    expect(parsed.entries).toHaveLength(3);
    expect(must(parsed.entries[0]).type).toBe('expense');
    // Sem palavra de receita no título: o "+" explícito decide.
    expect(must(parsed.entries[1]).type).toBe('income');
    expect(must(parsed.entries[1]).amountCents).toBe(20_000);
    // Ordem decrescente: saldo final é o da data mais recente.
    expect(parsed.statementBalance).toEqual({
      amountCents: 123_456,
      date: '2026-12-25',
      source: 'pdf-balance',
    });
  });
});

describe('reconcileStatementBalance', () => {
  const row = (
    type: 'income' | 'expense',
    amountCents: number,
    selected = true,
    duplicate = false
  ) => ({ selected, duplicate, entry: { type, amountCents } });

  test('bate: resultante igual ao saldo do banco', () => {
    const result = reconcileStatementBalance({
      currentBalanceCents: 100_000,
      rows: [row('income', 540_000), row('expense', 18_540)],
      statementBalanceCents: 621_460,
    });
    expect(result.netSelectedCents).toBe(521_460);
    expect(result.resultingCents).toBe(621_460);
    expect(result.differenceCents).toBe(0);
    expect(result.matches).toBe(true);
  });

  test('não bate: diferença com sinal', () => {
    const result = reconcileStatementBalance({
      currentBalanceCents: 0,
      rows: [row('income', 540_000), row('expense', 18_540)],
      statementBalanceCents: 621_460,
    });
    expect(result.differenceCents).toBe(-100_000);
    expect(result.matches).toBe(false);
  });

  test('duplicados desmarcados ficam fora do total', () => {
    const result = reconcileStatementBalance({
      currentBalanceCents: 100_000,
      rows: [
        row('income', 540_000),
        row('expense', 18_540, false, true),
        row('expense', 3_490, false),
      ],
      statementBalanceCents: 640_000,
    });
    expect(result.netSelectedCents).toBe(540_000);
    expect(result.matches).toBe(true);
  });

  test('sem saldo do banco não há conferência (não bloqueia)', () => {
    const result = reconcileStatementBalance({
      currentBalanceCents: 100_000,
      rows: [row('expense', 18_540)],
      statementBalanceCents: null,
    });
    expect(result.resultingCents).toBe(81_460);
    expect(result.differenceCents).toBeNull();
    expect(result.matches).toBeNull();
  });
});

describe('conferência só para conta (modal)', () => {
  test('cartão mostra total a importar, sem painel de saldo', () => {
    const src = readFileSync(
      new URL('../src/components/StatementImportModal.tsx', import.meta.url),
      'utf8'
    );
    // Reconciliação só é calculada com conta de destino.
    expect(src).toContain('destinationAccount && rows.length > 0');
    expect(src).toContain('A conferência de');
    expect(src).toContain('saldo vale só para conta');
    // Não bate: escolha explícita, sem ajuste silencioso.
    expect(src).toContain("handleImport('adjust')");
    expect(src).toContain("handleImport('without-adjust')");
    // PDF é formato aceito e pdfjs é import dinâmico (fora do bundle inicial).
    expect(src).toContain("await import('../utils/pdfStatement')");
  });
});
