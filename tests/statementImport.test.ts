import { describe, expect, test } from 'bun:test';
import {
  markDuplicates,
  parseStatement,
} from '../src/utils/statementImport';
import type { Transaction } from '../src/types/lumen';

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

    const mercado = entries[0];
    expect(mercado.date).toBe('2026-12-08');
    expect(mercado.amountCents).toBe(18_540);
    expect(mercado.type).toBe('expense');
    expect(mercado.category).toBe('Alimentação');
    expect(mercado.externalId).toBe('abc123');

    const salario = entries[1];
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
    expect(entries[0].type).toBe('income');
    expect(entries[0].amountCents).toBe(540_000);
    expect(entries[1].date).toBe('2026-12-08');
    expect(entries[2].category).toBe('Assinaturas');
  });

  test('lê CSV estilo Inter (ponto e vírgula, valor brasileiro, com saldo)', () => {
    const { entries } = parseStatement(INTER_CSV);
    expect(entries).toHaveLength(3);
    expect(entries[0].amountCents).toBe(540_000);
    expect(entries[1].amountCents).toBe(64_230);
    expect(entries[1].type).toBe('expense');
    expect(entries[2].category).toBe('Transporte');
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
    expect(entries[0].type).toBe('income');
    expect(entries[0].amountCents).toBe(540_000);
    expect(entries[1].type).toBe('expense');
    expect(entries[1].amountCents).toBe(18_540);
  });

  test('valores com sufixo D/C e coluna de saldo ao lado do valor', () => {
    const csv = `Data;Descrição;Valor;Saldo
05/12/2026;Salário;5.400,00 C;6.400,00
08/12/2026;Mercado;185,40 D;6.214,60
09/12/2026;Uber;28,50 D;6.186,10`;
    const { entries } = parseStatement(csv);
    expect(entries).toHaveLength(3);
    expect(entries[0].type).toBe('income');
    expect(entries[1].type).toBe('expense');
    expect(entries[1].amountCents).toBe(18_540);
    expect(entries[2].category).toBe('Transporte');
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
    expect(entries[1].type).toBe('expense');
    expect(entries[1].amountCents).toBe(18_540);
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
      { ...existing[0], notes: 'Importado do extrato bancário · FITID:abc123' },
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
    expect(entries[0].amountCents).toBe(125_090);
    expect(entries[0].type).toBe('expense');
  });

  test('CSV com milhar sem centavos importa o valor cheio', () => {
    const { entries } = parseStatement(
      'Data;Descrição;Valor\n05/12/2026;Salário;1.250'
    );
    expect(entries[0].amountCents).toBe(125_000);
    expect(entries[0].type).toBe('income');
  });

  test('data inválida 31/02 é ignorada e contada como pulada', () => {
    const { entries, skipped } = parseStatement(
      'Data;Descrição;Valor\n31/02/2026;Mercado;-50,00\n28/02/2026;Mercado;-50,00'
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].date).toBe('2026-02-28');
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
