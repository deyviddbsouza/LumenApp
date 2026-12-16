import { describe, expect, test } from 'bun:test';
import { buildTransactionsCsv } from '../../src/utils/transactionsList';
import { parseStatement } from '../../src/utils/statementImport';
import type { Transaction } from '../../src/types/lumen';
import {
  createTestDb,
  makeAccount,
  makeBudget,
  makeCard,
  makeGoal,
  makeSubscription,
  makeTx,
  must,
  seedUser,
  totalBalanceCents,
} from './helpers';

/**
 * O que existe hoje de "backup" (e o que NÃO existe):
 *
 * - NÃO há backup completo nem restore no produto (decisão do dono;
 *   não implementar aqui). O que existe é a exportação CSV de
 *   lançamentos (buildTransactionsCsv) e o parser de importação de
 *   extrato (parseStatement/parseCsv).
 * - Estes testes provam o round-trip do que existe e documentam as
 *   lacunas honestas: o CSV é uma exportação para planilha, não um
 *   backup restaurável.
 */

const representative: Transaction[] = [
  makeTx({
    title: 'Salário çãõ',
    type: 'income',
    category: 'Salário',
    amountCents: 850_000,
    date: '2026-12-01',
  }),
  makeTx({
    title: 'Mercado',
    type: 'expense',
    category: 'Mercado',
    amountCents: 123_456,
    date: '2026-12-02',
  }),
  makeTx({
    title: 'Transferência para reserva',
    type: 'transfer',
    category: 'Transferência',
    amountCents: 200_000,
    date: '2026-12-03',
  }),
  makeTx({
    title: 'Aluguel',
    type: 'expense',
    category: 'Moradia',
    amountCents: 250_000,
    status: 'pending',
    date: '2026-12-20',
  }),
  makeTx({
    title: 'Venda grande',
    type: 'income',
    category: 'Vendas',
    amountCents: 123_456_789,
    date: '2026-12-04',
  }),
];

/** Líquido como o CSV o escreve: despesa negativa, receita/transferência positivas. */
const signedExportNet = (txs: Transaction[]): number =>
  txs.reduce(
    (sum, tx) => sum + (tx.type === 'expense' ? -tx.amountCents : tx.amountCents),
    0
  );

describe('exportação CSV de lançamentos (o que existe)', () => {
  test('CSV tem BOM, cabeçalho, uma linha por lançamento, sinais e acentos', () => {
    const csv = buildTransactionsCsv(representative);

    expect(csv.startsWith('\uFEFF')).toBe(true);
    const lines = csv.replace(/^\uFEFF/, '').split('\n');
    expect(lines).toHaveLength(representative.length + 1);
    expect(lines[0]).toBe('Data;Descrição;Categoria;Tipo;Situação;Valor (BRL)');

    // Acentos preservados, data DD/MM/AAAA, receita positiva.
    expect(lines[1]).toBe('01/12/2026;Salário çãõ;Salário;Receita;Pago/Efetivado;8500,00');
    // Despesa negativa com vírgula decimal.
    expect(lines[2]).toContain('Despesa;Pago/Efetivado;-1234,56');
    // Transferência exportada como valor positivo.
    expect(lines[3]).toContain('Transferência;Pago/Efetivado;2000,00');
    // Pendente rotulado como tal.
    expect(lines[4]).toContain('Despesa;Pendente;-2500,00');
    // Valor grande sem separador de milhar (planilha lê como número).
    expect(lines[5]).toContain('1234567,89');
    expect(lines[5]).not.toContain('1.234.567');
  });

  test('round-trip: o parser de importação relê o próprio CSV com contagem e líquido corretos', () => {
    const csv = buildTransactionsCsv(representative);
    const parsed = parseStatement(csv);

    expect(parsed.format).toBe('csv');
    expect(parsed.skipped).toBe(0);
    expect(parsed.entries).toHaveLength(representative.length);

    const parsedNet = parsed.entries.reduce(
      (sum, entry) =>
        sum + (entry.type === 'income' ? entry.amountCents : -entry.amountCents),
      0
    );
    expect(parsedNet).toBe(signedExportNet(representative));

    // Data, título e valor de cada lançamento sobrevivem à ida e volta.
    for (const tx of representative) {
      const entry = must(
        parsed.entries.find((e) => e.title === tx.title),
        `entrada relida "${tx.title}"`
      );
      expect(entry.date).toBe(tx.date);
      expect(entry.amountCents).toBe(tx.amountCents);
    }
  });

  test('LACUNA documentada: reler o CSV NÃO reconstrói o lançamento original (não é backup restaurável)', () => {
    const csv = buildTransactionsCsv(representative);
    const parsed = parseStatement(csv);

    // Transferência volta como RECEITA: o parser de extrato só conhece
    // income/expense, então reimportar inflaria a receita e perderia a
    // conta de destino. O líquido bate, o significado não.
    const transfer = must(
      parsed.entries.find((e) => e.title === 'Transferência para reserva')
    );
    expect(transfer.type).toBe('income');

    // Situação (pending) não existe no formato de extrato: o aluguel
    // pendente volta sem status — reimportado, viraria lançamento comum.
    const rent = must(parsed.entries.find((e) => e.title === 'Aluguel'));
    expect('status' in rent).toBe(false);

    // Categoria não é preservada: o parser sugere outra pelo título.
    const market = must(parsed.entries.find((e) => e.title === 'Mercado'));
    expect(market.category).not.toBe('Mercado');

    // Conta, cartão, parcelas, notes/FITID e id nem entram no CSV.
    const header = must(csv.replace(/^\uFEFF/, '').split('\n')[0]);
    expect(header).not.toContain('Conta');
    expect(header).not.toContain('Cartão');
    expect(header).not.toContain('Parcela');
  });
});

describe('snapshot JSON dos dados (simulação manual, NÃO é backup do produto)', () => {
  test('getUserData serializado, reinserido via API pública num banco limpo, reproduz contagens e saldo', async () => {
    // ATENÇÃO: isto é uma simulação manual feita pelo teste para provar
    // que os dados exportados bastam para reconstruir o estado. O
    // produto NÃO tem feature de backup/restore (recusada pelo dono);
    // nenhum código de produção é exercitado além das APIs públicas.
    const source = createTestDb();
    const sourceUid = await seedUser(source, 'Origem');
    const checking = makeAccount({ name: 'Corrente', initialBalanceCents: 100_000 });
    const savings = makeAccount({
      name: 'Reserva',
      kind: 'savings',
      initialBalanceCents: 50_000,
    });
    const card = makeCard();
    await source.upsertAccount(sourceUid, checking, false);
    await source.upsertAccount(sourceUid, savings, false);
    await source.upsertCard(sourceUid, card, false);

    const txs = [
      makeTx({
        title: 'Salário',
        type: 'income',
        amountCents: 80_000,
        accountId: checking.id,
      }),
      makeTx({ title: 'Mercado', amountCents: 25_000, accountId: checking.id }),
      makeTx({
        title: 'Guardar na reserva',
        type: 'transfer',
        category: 'Transferência',
        amountCents: 30_000,
        accountId: checking.id,
        targetAccountId: savings.id,
      }),
      makeTx({
        title: 'Notebook parcelado',
        amountCents: 20_000,
        accountId: '',
        cardId: card.id,
        status: 'pending',
        installmentCurrent: 2,
        installmentTotal: 10,
        notes: 'FITID:20261210004',
      }),
    ];
    for (const tx of txs) await source.upsertTransaction(sourceUid, tx, false);
    await source.upsertBudget(sourceUid, makeBudget(), false);
    await source.upsertGoal(sourceUid, makeGoal(), false);
    await source.upsertSubscription(
      sourceUid,
      makeSubscription({ cardId: card.id }),
      false
    );
    const category = await source.createCategory(sourceUid, {
      name: 'Pets',
      kind: 'expense',
      icon: 'heart-pulse',
    });

    // Soft-deleted fica FORA do snapshot (getUserData não o expõe):
    // outra lacuna honesta — um "backup" assim não traria o Desfazer.
    const deleted = makeTx({ title: 'Excluído', accountId: checking.id });
    await source.upsertTransaction(sourceUid, deleted, false);
    await source.deleteTransaction(sourceUid, deleted.id);

    const snapshot = JSON.parse(
      JSON.stringify(await source.getUserData(sourceUid))
    ) as Awaited<ReturnType<typeof source.getUserData>>;
    expect(snapshot.transactions.map((t) => t.id)).not.toContain(deleted.id);
    const sourceBalance = await totalBalanceCents(source, sourceUid);

    // Banco limpo, usuário novo: reconstrução só com API pública.
    const target = createTestDb();
    const targetUid = await seedUser(target, 'Destino');
    for (const account of snapshot.accounts) {
      await target.upsertAccount(targetUid, account, false);
    }
    for (const snapshotCard of snapshot.cards) {
      await target.upsertCard(targetUid, snapshotCard, false);
    }
    for (const budget of snapshot.budgets) {
      await target.upsertBudget(targetUid, budget, false);
    }
    for (const goal of snapshot.goals) {
      await target.upsertGoal(targetUid, goal, false);
    }
    for (const subscription of snapshot.subscriptions) {
      await target.upsertSubscription(targetUid, subscription, false);
    }
    // Categoria não tem upsert com id: recriar gera id novo (nome/tipo/
    // ícone preservados, id não) — lacuna da reconstrução manual.
    for (const snapshotCategory of snapshot.categories) {
      const recreated = await target.createCategory(targetUid, {
        name: snapshotCategory.name,
        kind: snapshotCategory.kind,
        icon: snapshotCategory.icon,
      });
      expect(recreated.name).toBe(category.name);
      expect(recreated.kind).toBe(category.kind);
      expect(recreated.icon).toBe(category.icon);
      expect(recreated.id).not.toBe(category.id);
    }
    await target.insertTransactionsBulk(targetUid, snapshot.transactions);

    const rebuilt = await target.getUserData(targetUid);
    expect(rebuilt.accounts).toHaveLength(snapshot.accounts.length);
    expect(rebuilt.cards).toHaveLength(snapshot.cards.length);
    expect(rebuilt.transactions).toHaveLength(snapshot.transactions.length);
    expect(rebuilt.budgets).toHaveLength(snapshot.budgets.length);
    expect(rebuilt.goals).toHaveLength(snapshot.goals.length);
    expect(rebuilt.subscriptions).toHaveLength(snapshot.subscriptions.length);
    expect(rebuilt.categories).toHaveLength(snapshot.categories.length);
    // Ids dos lançamentos (e vínculos/parcelas/FITID) preservados.
    expect(rebuilt.transactions.map((t) => t.id).sort()).toEqual(
      snapshot.transactions.map((t) => t.id).sort()
    );
    const rebuiltCardTx = must(
      rebuilt.transactions.find((t) => t.cardId === card.id)
    );
    expect(rebuiltCardTx.installmentCurrent).toBe(2);
    expect(rebuiltCardTx.installmentTotal).toBe(10);
    expect(rebuiltCardTx.notes).toBe('FITID:20261210004');
    expect(await totalBalanceCents(target, targetUid)).toBe(sourceBalance);
  });
});
