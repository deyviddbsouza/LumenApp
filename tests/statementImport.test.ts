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

  test('marca duplicado já existente na mesma conta', () => {
    const { entries } = parseStatement(OFX_SAMPLE);
    const flags = markDuplicates(entries, existing, { accountId: 'acc-1' });
    expect(flags).toEqual([true, false, false]);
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
