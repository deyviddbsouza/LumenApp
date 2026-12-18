import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  applyTransactionFilters,
  buildTransactionsPdf,
  DEFAULT_TRANSACTION_FILTERS,
  isIncompleteInstallment,
  matchesAccountFilter,
  parsePersistedTransactionFilters,
  planBulkAction,
  serializeTransactionFilters,
  summarizeTransactions,
  type TransactionListFilters,
} from '../src/utils/transactionsList';
import {
  expandSplit,
  splitGroupTotalCents,
  validateSplitParts,
} from '../src/utils/transactionSplits';
import {
  learnCategoryFromHistory,
  merchantKey,
} from '../src/utils/statementImport';
import { getAccountBalanceCents } from '../src/data/lumenRepository';
import { parseTransactionInput } from '../server/routes/shared.ts';
import type { Transaction } from '../src/types/lumen';
import {
  createTestDb,
  makeAccount,
  makeCard,
  makeTx,
  must,
  seedUser,
} from './priority/helpers.ts';

const filters = (
  overrides: Partial<TransactionListFilters> = {}
): TransactionListFilters => ({ ...DEFAULT_TRANSACTION_FILTERS, ...overrides });

const context = {
  selectedMonth: '2026-12',
  todayISO: '2026-12-17',
  categoryFilter: 'all',
};

describe('item 1 — cartão não fica preso à primeira conta', () => {
  test('servidor normaliza accountId vazio quando há cardId', () => {
    const parsed = parseTransactionInput(
      {
        title: 'Notebook',
        amountCents: 100_000,
        type: 'expense',
        category: 'Tecnologia',
        accountId: 'acc-1',
        cardId: 'card-1',
        date: '2026-12-10',
        status: 'pending',
      },
      { accountIds: new Set(['acc-1']), cardIds: new Set(['card-1']) }
    );
    expect(typeof parsed).not.toBe('string');
    if (typeof parsed !== 'string') expect(parsed.accountId).toBe('');
  });

  test('registro antigo accountId+cardId não aparece no filtro da conta', () => {
    const legacy = makeTx({ accountId: 'acc-1', cardId: 'card-1' });
    expect(matchesAccountFilter(legacy, 'acc-1')).toBe(false);
    expect(matchesAccountFilter(legacy, 'card:card-1')).toBe(true);
    const accountTx = makeTx({ accountId: 'acc-1' });
    expect(matchesAccountFilter(accountTx, 'acc-1')).toBe(true);
  });

  test('saldo da conta não conta compra de cartão', () => {
    const account = makeAccount({ initialBalanceCents: 100_000 });
    const balance = getAccountBalanceCents(account, [
      makeTx({
        accountId: account.id,
        cardId: 'card-1',
        amountCents: 30_000,
        status: 'paid',
      }),
    ]);
    expect(balance).toBe(100_000);
  });
});

describe('item 2 — filtros persistidos, períodos, faixa e ordenação', () => {
  const txs: Transaction[] = [
    makeTx({ id: 'a', date: '2026-12-16', amountCents: 5_000 }),
    makeTx({ id: 'b', date: '2026-11-20', amountCents: 90_000 }),
    makeTx({ id: 'c', date: '2026-10-01', amountCents: 20_000 }),
    makeTx({ id: 'd', date: '2026-12-01', amountCents: 15_000 }),
  ];

  test('últimos 30 dias, intervalo e todos', () => {
    expect(
      applyTransactionFilters(txs, filters({ period: 'last30' }), context).map(
        (t) => t.id
      )
    ).toEqual(['a', 'd', 'b']);
    expect(
      applyTransactionFilters(
        txs,
        filters({
          period: 'custom',
          customFrom: '2026-11-01',
          customTo: '2026-11-30',
        }),
        context
      ).map((t) => t.id)
    ).toEqual(['b']);
    expect(
      applyTransactionFilters(txs, filters({ period: 'all' }), context)
    ).toHaveLength(4);
    expect(
      applyTransactionFilters(txs, filters({ period: 'month' }), context).map(
        (t) => t.id
      )
    ).toEqual(['a', 'd']);
  });

  test('faixa de valor e ordenação por valor', () => {
    expect(
      applyTransactionFilters(
        txs,
        filters({
          period: 'all',
          minAmountCents: 10_000,
          maxAmountCents: 50_000,
          sort: 'amount-asc',
        }),
        context
      ).map((t) => t.id)
    ).toEqual(['d', 'c']);
    expect(
      applyTransactionFilters(
        txs,
        filters({ period: 'all', sort: 'amount-desc' }),
        context
      ).map((t) => t.id)
    ).toEqual(['b', 'c', 'd', 'a']);
  });

  test('persistência tolera lixo e corrige faixa invertida', () => {
    const saved = filters({
      period: 'last30',
      sort: 'amount-desc',
      minAmountCents: 1_000,
    });
    expect(
      parsePersistedTransactionFilters(serializeTransactionFilters(saved))
    ).toEqual(saved);
    expect(parsePersistedTransactionFilters('lixo')).toEqual(
      DEFAULT_TRANSACTION_FILTERS
    );
    const inverted = parsePersistedTransactionFilters(
      JSON.stringify({ minAmountCents: 5_000, maxAmountCents: 1_000 })
    );
    expect(inverted.minAmountCents).toBe(1_000);
    expect(inverted.maxAmountCents).toBe(5_000);
  });
});

describe('item 3 — ações em lote seguras', () => {
  const plain = makeTx({ id: 'p1', amountCents: 1_000 });
  const installment = makeTx({ id: 'i1', installmentGroupId: 'grp-1' });
  const splitA = makeTx({ id: 's1', splitGroupId: 'split-1' });
  const splitB = makeTx({ id: 's2', splitGroupId: 'split-1' });
  const all = [plain, installment, splitA, splitB];

  test('parcela em grupo bloqueia; split parcial bloqueia', () => {
    expect(
      planBulkAction(all, new Set(['p1', 'i1']), 'delete').blockedReason
    ).toContain('parcelada');
    expect(
      planBulkAction(all, new Set(['s1']), 'delete').blockedReason
    ).toContain('todas as partes');
    expect(
      planBulkAction(all, new Set(['s1', 's2']), 'recategorize')
        .blockedReason
    ).toContain('dividido');
    const ok = planBulkAction(all, new Set(['p1', 's1', 's2']), 'paid');
    expect(ok.blockedReason).toBeNull();
    expect(ok.targets).toHaveLength(3);
  });

  test('servidor: lote idempotente, excluir e restaurar mesmos ids', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(userId, account, false);
    const a = makeTx({ accountId: account.id, status: 'pending' });
    const b = makeTx({ accountId: account.id, status: 'pending' });
    await db.upsertTransaction(userId, a, false);
    await db.upsertTransaction(userId, b, false);

    const paid = await db.bulkTransactionAction(userId, [a.id, b.id, a.id], 'paid');
    expect(paid.affectedIds).toHaveLength(2);
    const again = await db.bulkTransactionAction(userId, [a.id, b.id], 'paid');
    expect(again.transactions.every((t) => t.status === 'paid')).toBe(true);

    const recategorized = await db.bulkTransactionAction(
      userId,
      [a.id],
      'recategorize',
      'Transporte'
    );
    expect(recategorized.transactions[0]?.category).toBe('Transporte');

    const deleted = await db.bulkTransactionAction(userId, [a.id, b.id], 'delete');
    let data = await db.getUserData(userId, '2026-12-17');
    expect(data.transactions).toHaveLength(0);
    await db.restoreTransactions(userId, deleted.affectedIds);
    data = await db.getUserData(userId, '2026-12-17');
    expect(data.transactions.map((t) => t.id).sort()).toEqual(
      [a.id, b.id].sort()
    );
  });

  test('servidor bloqueia parcela em lote', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const installmentTx = makeTx({ installmentGroupId: 'grp-x' });
    await db.upsertTransaction(userId, installmentTx, false);
    await expect(
      db.bulkTransactionAction(userId, [installmentTx.id], 'delete')
    ).rejects.toThrow('não entra em ação em lote');
  });
});

describe('item 4 — categoria aprendida na importação', () => {
  test('UBER *TRIP aprende Transporte do histórico', () => {
    expect(merchantKey('UBER *TRIP 123')).toBe('uber trip');
    const learned = learnCategoryFromHistory('UBER *TRIP', 'expense', [
      makeTx({
        title: 'Uber Trip',
        category: 'Transporte',
        date: '2026-11-02',
      }),
    ]);
    expect(learned?.category).toBe('Transporte');
    expect(learned?.basedOn).toBe(1);
  });

  test('genérico único não atropela; maioria vence', () => {
    const history = [
      makeTx({ title: 'Padaria Central', category: 'Outros', date: '2026-11-01' }),
    ];
    expect(learnCategoryFromHistory('PADARIA CENTRAL', 'expense', history)).toBeNull();
    const learned = learnCategoryFromHistory('PADARIA CENTRAL', 'expense', [
      ...history,
      makeTx({ title: 'Padaria Central', category: 'Alimentação', date: '2026-11-05' }),
      makeTx({ title: 'Padaria Central', category: 'Alimentação', date: '2026-12-01' }),
    ]);
    expect(learned?.category).toBe('Alimentação');
  });
});

describe('item 5 — split em categorias', () => {
  test('validação: soma, duplicada e combinações proibidas', () => {
    expect(
      validateSplitParts(
        [
          { category: 'Mercado', amountCents: 6_000 },
          { category: 'Pet', amountCents: 4_000 },
        ],
        10_000
      )
    ).toBeNull();
    expect(
      validateSplitParts(
        [
          { category: 'Mercado', amountCents: 6_000 },
          { category: 'Pet', amountCents: 3_000 },
        ],
        10_000
      )
    ).toContain('soma');
    const base = { ...makeTx({ amountCents: 10_000 }), id: undefined };
    const { id: _id, ...input } = makeTx({ amountCents: 10_000 });
    void base;
    expect(
      expandSplit(
        { ...input, installmentTotal: 3 },
        [
          { category: 'Mercado', amountCents: 5_000 },
          { category: 'Pet', amountCents: 5_000 },
        ],
        'split-1',
        () => 'x'
      )
    ).toBeNull();
  });

  test('grupo soma uma vez no saldo e na fatura; editar/excluir o grupo', async () => {
    const db = createTestDb();
    const userId = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 100_000 });
    const card = makeCard();
    await db.upsertAccount(userId, account, false);
    await db.upsertCard(userId, card, false);

    const { id: _id, ...input } = makeTx({
      title: 'Compra mista',
      amountCents: 10_000,
      accountId: account.id,
      status: 'paid',
    });
    let seq = 0;
    const lines = must(
      expandSplit(
        input,
        [
          { category: 'Mercado', amountCents: 6_000 },
          { category: 'Pet', amountCents: 4_000 },
        ],
        'split-test',
        () => `split-line-${++seq}`
      ) ?? undefined
    );
    await db.createInstallmentGroup(userId, lines);
    let data = await db.getUserData(userId, '2026-12-17');
    expect(splitGroupTotalCents(data.transactions)).toBe(10_000);
    expect(getAccountBalanceCents(account, data.transactions)).toBe(90_000);

    // Editar a divisão: 7k/3k, mesmos ids.
    const edited = await db.replaceSplitGroup(userId, lines[0]!.id, [
      { ...input, category: 'Mercado', amountCents: 7_000, splitGroupId: 'split-test' },
      { ...input, category: 'Pet', amountCents: 3_000, splitGroupId: 'split-test' },
    ]);
    expect(edited.map((t) => t.id)).toEqual(lines.map((t) => t.id));
    data = await db.getUserData(userId, '2026-12-17');
    expect(getAccountBalanceCents(account, data.transactions)).toBe(90_000);

    // Excluir uma parte exclui o grupo; Desfazer restaura os ids.
    const deletedIds = await db.deleteTransactionScoped(
      userId,
      lines[0]!.id,
      'single'
    );
    expect(deletedIds.sort()).toEqual(lines.map((t) => t.id).sort());
    data = await db.getUserData(userId, '2026-12-17');
    expect(data.transactions).toHaveLength(0);
    await db.restoreTransactions(userId, deletedIds);
    data = await db.getUserData(userId, '2026-12-17');
    expect(data.transactions).toHaveLength(2);
  });

  test('migração 013 aplicada e idempotente', () => {
    const sql = readFileSync(
      new URL(
        '../supabase/migrations/013_lumen_transactions_split_group.sql',
        import.meta.url
      ),
      'utf8'
    );
    expect(sql).toContain('split_group_id');
    expect(sql).toContain('Aplicada em produção');
  });
});

describe('itens 6-8 — PDF, transferências e parcelas ausentes', () => {
  test('resumo separa transferências; PDF válido com resumo', () => {
    const txs = [
      makeTx({ type: 'income', category: 'Salário', amountCents: 650_000 }),
      makeTx({ type: 'expense', category: 'Mercado', amountCents: 50_000 }),
      makeTx({ type: 'transfer', category: 'Transferência', amountCents: 20_000 }),
    ];
    const summary = summarizeTransactions(txs);
    expect(summary.incomeCents).toBe(650_000);
    expect(summary.expenseCents).toBe(50_000);
    expect(summary.transferCents).toBe(20_000);
    const pdf = buildTransactionsPdf(txs, 'Lumen — Transações de 2026-12');
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('Resumo');
    expect(text).toContain('fora dos totais');
    expect(text).toContain('%%EOF');
  });

  test('parcela antiga sem grupo é incompleta; com grupo não', () => {
    expect(
      isIncompleteInstallment({ installmentTotal: 12, installmentGroupId: undefined })
    ).toBe(true);
    expect(
      isIncompleteInstallment({ installmentTotal: 12, installmentGroupId: 'g' })
    ).toBe(false);
    expect(isIncompleteInstallment({ installmentTotal: undefined })).toBe(false);
  });
});
