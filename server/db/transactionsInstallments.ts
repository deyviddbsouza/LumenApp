import type { Transaction } from '../../src/types/lumen.ts';
import {
  installmentScopeTargets,
  type InstallmentScope,
} from '../../src/utils/installments.ts';
import { DbHttpError } from './shared.ts';
import type { DbConstructor } from './base.ts';

/**
 * Grupo de parcelas: criação das linhas futuras e edição/exclusão
 * por escopo (só esta / esta e futuras / todas), reusando CRUD, bulk
 * e soft-delete existentes — vale nos três modos (Postgres, REST e
 * local) sem duplicar SQL. Sem grupo (registro antigo), todo escopo
 * cai para a própria linha.
 */
export function withTransactionsInstallments<TBase extends DbConstructor>(
  Base: TBase
) {
  return class extends Base {
    /** Insere as linhas do grupo de uma vez (bulk transacional no PG). */
    async createInstallmentGroup(
      userId: string,
      txs: Transaction[]
    ): Promise<Transaction[]> {
      const { created } = await this.insertTransactionsBulk(userId, txs);
      if (created.length !== txs.length) {
        // Sem externalId nada deveria ser ignorado; se algo foi,
        // desfaz o parcial para não deixar grupo pela metade.
        for (const tx of created) {
          await this.deleteTransaction(userId, tx.id).catch(() => {});
        }
        throw new DbHttpError(
          500,
          'Não foi possível criar todas as parcelas. Tente de novo.'
        );
      }
      return created;
    }

    private async scopeTargets(
      userId: string,
      txId: string,
      scope: InstallmentScope
    ): Promise<Transaction[]> {
      const data = await this.getUserData(userId);
      const target = data.transactions.find((t) => t.id === txId);
      if (!target) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      return installmentScopeTargets(data.transactions, target, scope);
    }

    /**
     * Edita por escopo. A linha tocada recebe o formulário inteiro;
     * as demais do escopo recebem os campos compartilhados (título,
     * valor da parcela, categoria, conta/cartão, notas) mantendo a
     * própria data, status e número da parcela.
     */
    async updateTransactionScoped(
      userId: string,
      input: Transaction,
      scope: InstallmentScope
    ): Promise<Transaction[]> {
      const targets = await this.scopeTargets(userId, input.id, scope);
      const saved: Transaction[] = [];
      for (const target of targets) {
        const next: Transaction =
          target.id === input.id
            ? {
                ...input,
                installmentCurrent: target.installmentCurrent,
                installmentTotal: target.installmentTotal,
                installmentGroupId: target.installmentGroupId,
                externalId: target.externalId,
              }
            : {
                ...target,
                title: input.title,
                amountCents: input.amountCents,
                type: input.type,
                category: input.category,
                accountId: input.accountId,
                targetAccountId: input.targetAccountId,
                cardId: input.cardId,
                notes: input.notes,
              };
        saved.push(await this.upsertTransaction(userId, next, true));
      }
      return saved;
    }

    /** Soft-delete por escopo; devolve os ids excluídos (p/ Desfazer). */
    async deleteTransactionScoped(
      userId: string,
      txId: string,
      scope: InstallmentScope
    ): Promise<string[]> {
      if (scope === 'single') {
        await this.deleteTransaction(userId, txId);
        return [txId];
      }
      const targets = await this.scopeTargets(userId, txId, scope);
      for (const target of targets) {
        await this.deleteTransaction(userId, target.id);
      }
      return targets.map((t) => t.id);
    }

    /** Desfazer da exclusão por escopo: restaura os mesmos ids. */
    async restoreTransactions(
      userId: string,
      txIds: string[]
    ): Promise<Transaction[]> {
      const restored: Transaction[] = [];
      for (const txId of txIds) {
        restored.push(await this.restoreTransaction(userId, txId));
      }
      return restored;
    }
  };
}
