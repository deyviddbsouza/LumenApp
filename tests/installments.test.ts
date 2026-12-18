import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  addMonthsClamped,
  expandInstallments,
  installmentAmountsCents,
  installmentScopeTargets,
} from '../src/utils/installments';
import { parseNaturalEntry } from '../src/utils/formatters';
import {
  getBudgetSpentCents,
  getCardFutureInstallments,
  getCardOpenInvoiceCents,
} from '../src/data/lumenRepository';
import type { Account, CreditCard, Transaction } from '../src/types/lumen';
import { createTestDb, makeAccount, makeCard, makeTx, must, seedUser } from './priority/helpers.ts';

const account: Account = {
  id: 'acc-1',
  name: 'Conta',
  institution: 'Banco',
  kind: 'checking',
  initialBalanceCents: 0,
};
const card: CreditCard = {
  id: 'card-1',
  name: 'Ultravioleta',
  issuer: 'Nubank',
  lastFour: '1234',
  limitCents: 1_000_000,
  closingDay: 10,
  dueDay: 17,
  network: 'Mastercard',
};

const base = (overrides: Partial<Omit<Transaction, 'id'>> = {}) => ({
  title: 'Notebook',
  amountCents: 30_000,
  type: 'expense' as const,
  category: 'Equipamentos',
  accountId: '',
  cardId: card.id,
  date: '2026-12-15',
  status: 'pending' as const,
  installmentCurrent: 3,
  installmentTotal: 12,
  ...overrides,
});

let seq = 0;
const expand = (
  overrides: Partial<Omit<Transaction, 'id'>> = {},
  mode: 'installment' | 'total' = 'installment'
) =>
  expandInstallments({
    base: base(overrides),
    mode,
    groupId: 'grp-1',
    makeId: () => `tx-${(seq += 1)}`,
  });

describe('parcelas futuras — expansão', () => {
  test('3/12 cria só 3..12, sem inventar passado, futuras pendentes', () => {
    const rows = must(expand() ?? undefined, 'grupo');
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.installmentCurrent)).toEqual([
      3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(rows.every((r) => r.installmentGroupId === 'grp-1')).toBe(true);
    expect(rows[0]?.date).toBe('2026-12-15');
    expect(must(rows[1]).date).toBe('2027-01-15'); // virada de ano
    expect(must(rows[9]).date).toBe('2027-09-15');
    expect(rows.slice(1).every((r) => r.status === 'pending')).toBe(true);
  });

  test('atual paga não paga as futuras', () => {
    const rows = must(expand({ status: 'paid' }) ?? undefined);
    expect(rows[0]?.status).toBe('paid');
    expect(rows.slice(1).every((r) => r.status === 'pending')).toBe(true);
  });

  test('1/12 cria todas; 12/12 e avulso não expandem', () => {
    expect(expand({ installmentCurrent: 1 })).toHaveLength(12);
    expect(expand({ installmentCurrent: 12 })).toBeNull();
    expect(expand({ installmentTotal: undefined })).toBeNull();
    expect(expand({ type: 'transfer', cardId: undefined })).toBeNull();
  });

  test('datas mensais com clamp: 31/jan → 28/fev → 31/mar', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29'); // bissexto
    expect(addMonthsClamped('2026-12-31', 1)).toBe('2027-01-31');
    const rows = must(
      expand({ date: '2027-01-31', installmentCurrent: 1, installmentTotal: 3 }) ??
        undefined
    );
    expect(rows.map((r) => r.date)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ]);
  });

  test("modo 'total' divide em centavos exatos somando o total", () => {
    const amounts = installmentAmountsCents({
      amountCents: 100_000, // R$ 1.000 em 3x
      current: 1,
      total: 3,
      mode: 'total',
    });
    expect(amounts).toEqual([33_334, 33_333, 33_333]);
    expect(amounts.reduce((s, v) => s + v, 0)).toBe(100_000);
    // 3/12 de R$ 3.600: restantes valem a fatia de 1/12, sem recriar pago.
    const rest = installmentAmountsCents({
      amountCents: 360_000,
      current: 3,
      total: 12,
      mode: 'total',
    });
    expect(rest).toHaveLength(10);
    expect(rest.every((v) => v === 30_000)).toBe(true);
  });

  test("modo 'installment' repete o valor de cada parcela", () => {
    expect(
      installmentAmountsCents({
        amountCents: 50_000,
        current: 1,
        total: 3,
        mode: 'installment',
      })
    ).toEqual([50_000, 50_000, 50_000]);
  });
});

describe('parcelas futuras — semântica no lançamento rápido', () => {
  test('"3600 em 12x" é total; "3x de 500" é valor da parcela', () => {
    const total = parseNaturalEntry('Notebook 3600 em 12x no Ultravioleta', [account], [card]);
    expect(total?.installmentAmountMode).toBe('total');
    expect(total?.amountCents).toBe(360_000);

    const per = parseNaturalEntry('notebook 3x de 500', [account], []);
    expect(per?.installmentAmountMode).toBe('installment');
    expect(per?.amountCents).toBe(50_000);

    const parcels = parseNaturalEntry('notebook 3 parcelas de 500', [account], []);
    expect(parcels?.installmentAmountMode).toBe('installment');

    const after = parseNaturalEntry('notebook parcelado em 48x 100', [account], []);
    expect(after?.installmentAmountMode).toBe('installment');
  });
});

describe('parcelas futuras — fatura e planejamento enxergam', () => {
  test('futura fora da fatura aberta, dentro das próximas e do mês dela', () => {
    const rows = must(expand() ?? undefined);
    // Referência = data da parcela 3: só ela está na fatura aberta.
    expect(getCardOpenInvoiceCents(card, rows, '2026-12-15')).toBe(30_000);
    const future = getCardFutureInstallments(card, rows, '2026-12-15');
    expect(future).toEqual({ totalCents: 270_000, count: 9 });
    // Planejamento do mês da parcela 5 (fev/2027) enxerga a parcela.
    expect(getBudgetSpentCents('Equipamentos', '2027-02', rows)).toBe(30_000);
    expect(getBudgetSpentCents('Equipamentos', '2026-12', rows)).toBe(30_000);
  });
});

describe('parcelas futuras — escopos no banco local', () => {
  test('criar grupo, editar futuras, excluir todas e desfazer', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Parcelas');
    const acc = makeAccount();
    await db.upsertAccount(uid, acc, false);
    const crd = makeCard();
    await db.upsertCard(uid, crd, false);

    const rows = must(
      expandInstallments({
        base: base({ accountId: acc.id, cardId: crd.id }),
        mode: 'installment',
        groupId: 'grp-db',
        makeId: () => `tx-${(seq += 1)}`,
      }) ?? undefined
    );
    await db.createInstallmentGroup(uid, rows);
    let data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(10);
    expect(
      data.transactions.every((t) => t.installmentGroupId === 'grp-db')
    ).toBe(true);

    // Editar escopo futuras a partir da parcela 5: 5..12 mudam, 3 e 4 não.
    const p5 = must(
      data.transactions.find((t) => t.installmentCurrent === 5)
    );
    await db.updateTransactionScoped(
      uid,
      { ...p5, title: 'Notebook Pro', amountCents: 31_000 },
      'future'
    );
    data = await db.getUserData(uid);
    const byN = new Map(data.transactions.map((t) => [t.installmentCurrent, t]));
    expect(byN.get(3)?.title).toBe('Notebook');
    expect(byN.get(4)?.amountCents).toBe(30_000);
    expect(byN.get(5)?.title).toBe('Notebook Pro');
    expect(byN.get(12)?.amountCents).toBe(31_000);
    // Datas individuais preservadas na edição em grupo.
    expect(byN.get(12)?.date).toBe('2027-09-15');

    // Excluir todas + desfazer restaura o grupo inteiro, mesmos ids.
    const p3 = must(byN.get(3));
    const deletedIds = await db.deleteTransactionScoped(uid, p3.id, 'all');
    expect(deletedIds).toHaveLength(10);
    data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(0);

    const restored = await db.restoreTransactions(uid, deletedIds);
    expect(restored).toHaveLength(10);
    data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(10);
    expect(new Set(data.transactions.map((t) => t.id))).toEqual(
      new Set(deletedIds)
    );
  });

  test('registro antigo sem grupo: escopo cai para a própria linha', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Antigo');
    const acc = makeAccount();
    await db.upsertAccount(uid, acc, false);
    const legacy = makeTx({
      accountId: acc.id,
      installmentCurrent: 3,
      installmentTotal: 12,
    });
    await db.upsertTransaction(uid, legacy, false);
    const targets = installmentScopeTargets([legacy], legacy, 'all');
    expect(targets).toEqual([legacy]);
    const deletedIds = await db.deleteTransactionScoped(uid, legacy.id, 'all');
    expect(deletedIds).toEqual([legacy.id]);
    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(0);
  });

  test('bulk/importação não expande nem duplica grupo', async () => {
    const db = createTestDb();
    const uid = await seedUser(db, 'Importa');
    const acc = makeAccount();
    await db.upsertAccount(uid, acc, false);
    const row = makeTx({
      accountId: acc.id,
      installmentCurrent: 3,
      installmentTotal: 12,
      externalId: 'FITID-1',
    });
    const first = await db.insertTransactionsBulk(uid, [row]);
    expect(first.created).toHaveLength(1);
    const again = await db.insertTransactionsBulk(uid, [
      { ...row, id: 'tx-reimport' },
    ]);
    expect(again.created).toHaveLength(0);
    expect(again.skipped).toBe(1);
    const data = await db.getUserData(uid);
    expect(data.transactions).toHaveLength(1);
  });
});

describe('parcelas futuras — migração 011', () => {
  test('arquivo existe, idempotente e sem backfill silencioso', () => {
    const sql = readFileSync(
      'supabase/migrations/011_lumen_transactions_installment_group.sql',
      'utf8'
    );
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS installment_group_id');
    expect(sql).not.toMatch(/UPDATE\s+public\.lumen_transactions/i);
  });
});
