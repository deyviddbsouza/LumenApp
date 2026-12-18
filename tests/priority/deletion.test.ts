import { describe, expect, test } from 'bun:test';
import {
  captureError,
  createFileTestDb,
  createTestDb,
  httpStatus,
  makeAccount,
  makeCard,
  makeTx,
  must,
  reopenFileTestDb,
  seedUser,
  totalBalanceCents,
  type TestDb,
} from './helpers';

/**
 * Exclusão de lançamentos/contas/cartões na camada de banco real (local
 * isolado): soft-delete + Desfazer (restore), purge após 30 dias e
 * soft delete em cascata de conta/cartão com Desfazer.
 *
 * Nota sobre o purge: ele tem throttle de 1×/hora por usuário POR
 * INSTÂNCIA (e getUserData o dispara). Os testes de purge usam arquivo
 * temporário e reabrem o banco — instância nova zera o throttle, como
 * reiniciar o processo.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Envelhece o deletedAt direto no armazenamento cru (simula o tempo passar). */
function ageDeletedAt(db: TestDb, userId: string, txId: string, daysAgo: number): void {
  const raw = db.getLocalData(userId);
  const tx = must(
    raw.transactions.find((t) => t.id === txId),
    `lançamento cru ${txId}`
  );
  tx.deletedAt = new Date(Date.now() - daysAgo * DAY_MS).toISOString();
  db.saveLocal();
}

describe('soft-delete e restore (Desfazer)', () => {
  test('excluído some de getUserData e do saldo, mas continua no armazenamento cru', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const account = makeAccount({ initialBalanceCents: 100_000 });
    await db.upsertAccount(uid, account, false);
    const income = makeTx({
      title: 'Salário',
      type: 'income',
      amountCents: 50_000,
      accountId: account.id,
    });
    const expense = makeTx({ title: 'Mercado', amountCents: 20_000, accountId: account.id });
    await db.upsertTransaction(uid, income, false);
    await db.upsertTransaction(uid, expense, false);
    expect(await totalBalanceCents(db, uid)).toBe(130_000);

    await db.deleteTransaction(uid, expense.id);

    const visible = await db.getUserData(uid);
    expect(visible.transactions.map((t) => t.id)).toEqual([income.id]);
    // Saldo volta a ignorar a despesa excluída.
    expect(await totalBalanceCents(db, uid)).toBe(150_000);

    const raw = db.getLocalData(uid);
    expect(raw.transactions).toHaveLength(2);
    const deleted = must(raw.transactions.find((t) => t.id === expense.id));
    expect(typeof deleted.deletedAt).toBe('string');
    expect(deleted.amountCents).toBe(20_000);
  });

  test('restore devolve o MESMO id com vínculos íntegros (conta, cartão, parcelas, transferência, FITID)', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const origin = makeAccount({ name: 'Corrente' });
    const target = makeAccount({ name: 'Reserva', kind: 'savings' });
    const card = makeCard();
    await db.upsertAccount(uid, origin, false);
    await db.upsertAccount(uid, target, false);
    await db.upsertCard(uid, card, false);

    const cardTx = makeTx({
      title: 'Notebook parcelado',
      amountCents: 30_000,
      accountId: '',
      cardId: card.id,
      status: 'pending',
      installmentCurrent: 3,
      installmentTotal: 12,
      notes: 'FITID:20261210001',
    });
    const transfer = makeTx({
      title: 'Guardar na reserva',
      type: 'transfer',
      category: 'Transferência',
      amountCents: 40_000,
      accountId: origin.id,
      targetAccountId: target.id,
      notes: 'FITID:20261210002',
    });
    await db.upsertTransaction(uid, cardTx, false);
    await db.upsertTransaction(uid, transfer, false);
    const balanceBefore = await totalBalanceCents(db, uid);

    await db.deleteTransaction(uid, cardTx.id);
    await db.deleteTransaction(uid, transfer.id);
    expect((await db.getUserData(uid)).transactions).toHaveLength(0);

    const restoredCard = await db.restoreTransaction(uid, cardTx.id);
    expect(restoredCard.id).toBe(cardTx.id);
    expect(restoredCard.deletedAt).toBeUndefined();
    expect(restoredCard.cardId).toBe(card.id);
    expect(restoredCard.installmentCurrent).toBe(3);
    expect(restoredCard.installmentTotal).toBe(12);
    expect(restoredCard.status).toBe('pending');
    expect(restoredCard.notes).toBe('FITID:20261210001');

    const restoredTransfer = await db.restoreTransaction(uid, transfer.id);
    expect(restoredTransfer.id).toBe(transfer.id);
    expect(restoredTransfer.deletedAt).toBeUndefined();
    expect(restoredTransfer.accountId).toBe(origin.id);
    expect(restoredTransfer.targetAccountId).toBe(target.id);
    expect(restoredTransfer.notes).toBe('FITID:20261210002');

    const visible = await db.getUserData(uid);
    expect(visible.transactions.map((t) => t.id).sort()).toEqual(
      [cardTx.id, transfer.id].sort()
    );
    expect(await totalBalanceCents(db, uid)).toBe(balanceBefore);
  });

  test('excluir de novo é idempotente: mantém o deletedAt original (não estende a retenção)', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(uid, account, false);
    const tx = makeTx({ accountId: account.id });
    await db.upsertTransaction(uid, tx, false);

    await db.deleteTransaction(uid, tx.id);
    const firstDeletedAt = must(
      db.getLocalData(uid).transactions.find((t) => t.id === tx.id)
    ).deletedAt;
    expect(typeof firstDeletedAt).toBe('string');

    await db.deleteTransaction(uid, tx.id);
    await db.deleteTransaction(uid, tx.id);
    const after = must(db.getLocalData(uid).transactions.find((t) => t.id === tx.id));
    expect(after.deletedAt).toBe(firstDeletedAt);
    expect(db.getLocalData(uid).transactions).toHaveLength(1);

    // Id inexistente: no-op silencioso, nada muda.
    await db.deleteTransaction(uid, 'tx-que-nao-existe');
    expect(db.getLocalData(uid).transactions).toHaveLength(1);
  });

  test('restore de lançamento já visível é idempotente; id inexistente responde 404', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const account = makeAccount();
    await db.upsertAccount(uid, account, false);
    const tx = makeTx({ accountId: account.id, notes: 'FITID:abc' });
    await db.upsertTransaction(uid, tx, false);

    const restored = await db.restoreTransaction(uid, tx.id);
    expect(restored.id).toBe(tx.id);
    expect(restored.deletedAt).toBeUndefined();
    expect(restored.notes).toBe('FITID:abc');
    expect((await db.getUserData(uid)).transactions).toHaveLength(1);

    const err = await captureError(() => db.restoreTransaction(uid, 'tx-que-nao-existe'));
    expect(httpStatus(err)).toBe(404);
  });
});

describe('purge após 30 dias (retenção do soft-delete)', () => {
  test('excluído há >30 dias some de vez; excluído recente fica e continua restaurável', async () => {
    const { db, filePath, cleanup } = createFileTestDb();
    try {
      const uid = await seedUser(db);
      const account = makeAccount();
      await db.upsertAccount(uid, account, false);
      const old = makeTx({ title: 'Antigo', accountId: account.id });
      const recent = makeTx({ title: 'Recente', accountId: account.id });
      const visible = makeTx({ title: 'Visível', accountId: account.id });
      await db.upsertTransaction(uid, old, false);
      await db.upsertTransaction(uid, recent, false);
      await db.upsertTransaction(uid, visible, false);
      await db.deleteTransaction(uid, old.id);
      await db.deleteTransaction(uid, recent.id);
      ageDeletedAt(db, uid, old.id, 31);
      ageDeletedAt(db, uid, recent.id, 29);

      // Instância nova = throttle do purge zerado.
      const restarted = reopenFileTestDb(filePath);
      expect(await restarted.purgeExpiredDeletedTransactions(uid)).toBe(1);

      const rawIds = restarted.getLocalData(uid).transactions.map((t) => t.id);
      expect(rawIds).not.toContain(old.id);
      expect(rawIds.sort()).toEqual([recent.id, visible.id].sort());
      // O recente segue soft-deleted (invisível, mas presente no cru).
      const recentRaw = must(
        restarted.getLocalData(uid).transactions.find((t) => t.id === recent.id)
      );
      expect(typeof recentRaw.deletedAt).toBe('string');
      expect((await restarted.getUserData(uid)).transactions.map((t) => t.id)).toEqual([
        visible.id,
      ]);

      const restored = await restarted.restoreTransaction(uid, recent.id);
      expect(restored.id).toBe(recent.id);
      // O purgado não volta: restore responde 404.
      const err = await captureError(() => restarted.restoreTransaction(uid, old.id));
      expect(httpStatus(err)).toBe(404);
    } finally {
      cleanup();
    }
  });

  test('lançamento RESTAURADO nunca é purgado, mesmo com exclusão antiga', async () => {
    const { db, filePath, cleanup } = createFileTestDb();
    try {
      const uid = await seedUser(db);
      const account = makeAccount();
      await db.upsertAccount(uid, account, false);
      const tx = makeTx({ accountId: account.id });
      await db.upsertTransaction(uid, tx, false);

      await db.deleteTransaction(uid, tx.id);
      ageDeletedAt(db, uid, tx.id, 45);
      // Desfazer depois de 45 dias (antes de qualquer purge rodar).
      const restored = await db.restoreTransaction(uid, tx.id);
      expect(restored.deletedAt).toBeUndefined();

      const restarted = reopenFileTestDb(filePath);
      expect(await restarted.purgeExpiredDeletedTransactions(uid)).toBe(0);
      expect((await restarted.getUserData(uid)).transactions.map((t) => t.id)).toEqual([
        tx.id,
      ]);
      expect(restarted.getLocalData(uid).transactions).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  test('purge de um usuário não toca os excluídos de outro', async () => {
    const { db, filePath, cleanup } = createFileTestDb();
    try {
      const uidA = await seedUser(db, 'Usuária A');
      const uidB = await seedUser(db, 'Usuário B');
      const accountA = makeAccount();
      const accountB = makeAccount();
      await db.upsertAccount(uidA, accountA, false);
      await db.upsertAccount(uidB, accountB, false);
      const txA = makeTx({ accountId: accountA.id });
      const txB = makeTx({ accountId: accountB.id });
      await db.upsertTransaction(uidA, txA, false);
      await db.upsertTransaction(uidB, txB, false);
      await db.deleteTransaction(uidA, txA.id);
      await db.deleteTransaction(uidB, txB.id);
      ageDeletedAt(db, uidA, txA.id, 40);
      ageDeletedAt(db, uidB, txB.id, 40);

      const restarted = reopenFileTestDb(filePath);
      expect(await restarted.purgeExpiredDeletedTransactions(uidA)).toBe(1);
      expect(restarted.getLocalData(uidA).transactions).toHaveLength(0);
      // O do outro usuário continua lá (ainda soft-deleted, restaurável).
      const rawB = restarted.getLocalData(uidB).transactions;
      expect(rawB.map((t) => t.id)).toEqual([txB.id]);
      expect(typeof must(rawB[0]).deletedAt).toBe('string');
      const restoredB = await restarted.restoreTransaction(uidB, txB.id);
      expect(restoredB.id).toBe(txB.id);
    } finally {
      cleanup();
    }
  });
});

describe('excluir conta/cartão: soft delete em cascata com Desfazer', () => {
  test('deleteAccount some com conta e vinculados; restore traz tudo com os mesmos ids', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const doomed = makeAccount({ name: 'Conta a excluir' });
    const keeper = makeAccount({ name: 'Conta que fica' });
    await db.upsertAccount(uid, doomed, false);
    await db.upsertAccount(uid, keeper, false);

    const visibleTx = makeTx({ title: 'Visível', accountId: doomed.id });
    const deletedTx = makeTx({ title: 'Já excluído', accountId: doomed.id });
    const transferIn = makeTx({
      title: 'Transferência para a conta excluída',
      type: 'transfer',
      amountCents: 5_000,
      accountId: keeper.id,
      targetAccountId: doomed.id,
    });
    const unrelated = makeTx({ title: 'Da outra conta', accountId: keeper.id });
    for (const tx of [visibleTx, deletedTx, transferIn, unrelated]) {
      await db.upsertTransaction(uid, tx, false);
    }
    await db.deleteTransaction(uid, deletedTx.id);

    await db.deleteAccount(uid, doomed.id);

    // Some da leitura, mas continua no armazenamento cru (soft).
    const visible = await db.getUserData(uid);
    expect(visible.accounts.map((a) => a.id)).toEqual([keeper.id]);
    expect(visible.transactions.map((t) => t.id)).toEqual([unrelated.id]);
    const raw = db.getLocalData(uid);
    expect(raw.accounts.map((a) => a.id).sort()).toEqual(
      [doomed.id, keeper.id].sort()
    );
    expect(raw.transactions).toHaveLength(4);

    // Desfazer: conta e lançamentos da cascata voltam com os mesmos
    // ids; o já excluído antes continua excluído.
    await db.restoreAccount(uid, doomed.id);
    const restored = await db.getUserData(uid);
    expect(restored.accounts.map((a) => a.id).sort()).toEqual(
      [doomed.id, keeper.id].sort()
    );
    expect(restored.transactions.map((t) => t.id).sort()).toEqual(
      [visibleTx.id, transferIn.id, unrelated.id].sort()
    );

    // Restaurar de novo é idempotente; conta inexistente é 404.
    await db.restoreAccount(uid, doomed.id);
    const err = await captureError(() =>
      db.restoreAccount(uid, 'acc_inexistente')
    );
    expect(httpStatus(err)).toBe(404);
  });

  test('deleteCard some com cartão e compras; restore traz com os mesmos ids', async () => {
    const db = createTestDb();
    const uid = await seedUser(db);
    const account = makeAccount();
    const card = makeCard();
    await db.upsertAccount(uid, account, false);
    await db.upsertCard(uid, card, false);

    const visibleTx = makeTx({
      title: 'Compra no cartão',
      accountId: '',
      cardId: card.id,
      status: 'pending',
      installmentCurrent: 1,
      installmentTotal: 6,
    });
    const deletedTx = makeTx({
      title: 'Compra excluída do cartão',
      accountId: '',
      cardId: card.id,
      status: 'pending',
    });
    const unrelated = makeTx({ title: 'Na conta', accountId: account.id });
    for (const tx of [visibleTx, deletedTx, unrelated]) {
      await db.upsertTransaction(uid, tx, false);
    }
    await db.deleteTransaction(uid, deletedTx.id);

    await db.deleteCard(uid, card.id);

    const visible = await db.getUserData(uid);
    expect(visible.cards).toHaveLength(0);
    expect(visible.transactions.map((t) => t.id)).toEqual([unrelated.id]);

    await db.restoreCard(uid, card.id);
    const restored = await db.getUserData(uid);
    expect(restored.cards.map((c) => c.id)).toEqual([card.id]);
    expect(restored.transactions.map((t) => t.id).sort()).toEqual(
      [visibleTx.id, unrelated.id].sort()
    );

    const err = await captureError(() => db.restoreCard(uid, 'card_x'));
    expect(httpStatus(err)).toBe(404);
  });
});
