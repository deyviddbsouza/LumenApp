import { describe, expect, test } from 'bun:test';
import {
  createFileTestDb,
  makeAccount,
  makeBudget,
  makeCard,
  makeGoal,
  makeSubscription,
  makeTx,
  must,
  reopenFileTestDb,
  seedUser,
  totalBalanceCents,
} from './helpers';

/**
 * Persistência/reinicialização: banco sobre arquivo temporário; criar
 * outra instância sobre o mesmo arquivo simula reiniciar o processo
 * (cache novo, tudo relido do disco). Nada aqui toca produção.
 */
describe('persistência em arquivo (reiniciar o processo)', () => {
  test('dados, saldo, soft-delete e revogação de sessão sobrevivem a dois restarts; escrita pós-restart persiste', async () => {
    const { db, filePath, cleanup } = createFileTestDb();
    try {
      const uid = await seedUser(db);
      const checking = makeAccount({
        name: 'Corrente',
        initialBalanceCents: 100_000,
      });
      const savings = makeAccount({
        name: 'Reserva',
        kind: 'savings',
        initialBalanceCents: 50_000,
      });
      const card = makeCard();
      await db.upsertAccount(uid, checking, false);
      await db.upsertAccount(uid, savings, false);
      await db.upsertCard(uid, card, false);

      const income = makeTx({
        title: 'Salário',
        type: 'income',
        amountCents: 80_000,
        accountId: checking.id,
      });
      const expense = makeTx({
        title: 'Mercado',
        amountCents: 25_000,
        accountId: checking.id,
      });
      const transfer = makeTx({
        title: 'Guardar na reserva',
        type: 'transfer',
        category: 'Transferência',
        amountCents: 30_000,
        accountId: checking.id,
        targetAccountId: savings.id,
      });
      const cardTx = makeTx({
        title: 'Notebook parcelado',
        amountCents: 20_000,
        accountId: '',
        cardId: card.id,
        status: 'pending',
        installmentCurrent: 2,
        installmentTotal: 10,
        notes: 'FITID:20261210003',
      });
      const toDelete = makeTx({
        title: 'Excluído antes do restart',
        amountCents: 7_000,
        accountId: checking.id,
      });
      for (const tx of [income, expense, transfer, cardTx, toDelete]) {
        await db.upsertTransaction(uid, tx, false);
      }

      const budget = makeBudget({ category: 'Mercado', limitCents: 90_000 });
      const goal = makeGoal({ title: 'Reserva de emergência' });
      const subscription = makeSubscription({ cardId: card.id });
      await db.upsertBudget(uid, budget, false);
      await db.upsertGoal(uid, goal, false);
      await db.upsertSubscription(uid, subscription, false);
      const category = await db.createCategory(uid, {
        name: 'Pets',
        kind: 'expense',
        icon: 'heart-pulse',
      });

      // Revoga a sessão (logout/troca de senha) e exclui um lançamento
      // ANTES de "reiniciar": os dois precisam sobreviver ao restart.
      const versionBefore = await db.getSessionVersion(uid);
      const revokedVersion = await db.bumpSessionVersion(uid);
      expect(revokedVersion).toBe(versionBefore + 1);
      await db.deleteTransaction(uid, toDelete.id);

      const visibleIdsBefore = (await db.getUserData(uid)).transactions
        .map((t) => t.id)
        .sort();
      const balanceBefore = await totalBalanceCents(db, uid);
      expect(visibleIdsBefore).toEqual(
        [income.id, expense.id, transfer.id, cardTx.id].sort()
      );

      /* -------- 1º restart -------- */
      const restarted = reopenFileTestDb(filePath);
      const data = await restarted.getUserData(uid);

      expect(data.accounts.map((a) => a.id).sort()).toEqual(
        [checking.id, savings.id].sort()
      );
      expect(data.cards.map((c) => c.id)).toEqual([card.id]);
      expect(data.transactions.map((t) => t.id).sort()).toEqual(visibleIdsBefore);
      expect(data.budgets.map((b) => b.id)).toEqual([budget.id]);
      expect(must(data.budgets[0]).limitCents).toBe(90_000);
      expect(data.goals.map((g) => g.id)).toEqual([goal.id]);
      expect(must(data.goals[0]).title).toBe('Reserva de emergência');
      expect(data.subscriptions.map((s) => s.id)).toEqual([subscription.id]);
      expect(must(data.subscriptions[0]).cardId).toBe(card.id);
      expect(data.categories.map((c) => c.id)).toEqual([category.id]);
      expect(must(data.categories[0]).name).toBe('Pets');
      expect(await totalBalanceCents(restarted, uid)).toBe(balanceBefore);

      const cardTxAfter = must(data.transactions.find((t) => t.id === cardTx.id));
      expect(cardTxAfter.installmentCurrent).toBe(2);
      expect(cardTxAfter.installmentTotal).toBe(10);
      expect(cardTxAfter.notes).toBe('FITID:20261210003');

      // Soft-deleted continua invisível, mas presente no cru.
      expect(data.transactions.map((t) => t.id)).not.toContain(toDelete.id);
      const rawDeleted = must(
        restarted.getLocalData(uid).transactions.find((t) => t.id === toDelete.id)
      );
      expect(typeof rawDeleted.deletedAt).toBe('string');

      // Token antigo não volta: a versão revogada continua valendo após
      // o restart, e um novo bump parte dela (não reseta).
      const versionAfterRestart = await restarted.getSessionVersion(uid);
      expect(versionAfterRestart).toBeGreaterThanOrEqual(revokedVersion);
      expect(versionAfterRestart).toBeGreaterThan(versionBefore);
      const bumpedAgain = await restarted.bumpSessionVersion(uid);
      expect(bumpedAgain).toBe(versionAfterRestart + 1);

      // Escrita feita DEPOIS do restart...
      const postRestartTx = makeTx({
        title: 'Criado após o restart',
        type: 'income',
        amountCents: 12_345,
        accountId: savings.id,
      });
      await restarted.upsertTransaction(uid, postRestartTx, false);
      const balanceAfterWrite = await totalBalanceCents(restarted, uid);
      expect(balanceAfterWrite).toBe(balanceBefore + 12_345);

      /* -------- 2º restart -------- */
      const restartedAgain = reopenFileTestDb(filePath);
      const data2 = await restartedAgain.getUserData(uid);
      expect(data2.transactions.map((t) => t.id)).toContain(postRestartTx.id);
      expect(await totalBalanceCents(restartedAgain, uid)).toBe(balanceAfterWrite);
      expect(await restartedAgain.getSessionVersion(uid)).toBeGreaterThanOrEqual(
        bumpedAgain
      );

      // ...e o soft-deleted de antes do 1º restart segue invisível e
      // restaurável depois do 2º, com o mesmo id.
      expect(data2.transactions.map((t) => t.id)).not.toContain(toDelete.id);
      const restored = await restartedAgain.restoreTransaction(uid, toDelete.id);
      expect(restored.id).toBe(toDelete.id);
      expect(restored.deletedAt).toBeUndefined();
      expect(
        (await restartedAgain.getUserData(uid)).transactions.map((t) => t.id)
      ).toContain(toDelete.id);
    } finally {
      cleanup();
    }
  });
});
