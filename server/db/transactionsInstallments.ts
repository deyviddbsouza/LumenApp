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
        // Parte de lançamento dividido exclui o grupo inteiro: deixar
        // uma parte órfã distorceria o total da compra.
        const data = await this.getUserData(userId);
        const target = data.transactions.find((t) => t.id === txId);
        if (target?.splitGroupId) {
          const members = data.transactions.filter(
            (t) => t.splitGroupId === target.splitGroupId
          );
          for (const member of members) {
            await this.deleteTransaction(userId, member.id);
          }
          return members.map((t) => t.id);
        }
        await this.deleteTransaction(userId, txId);
        return [txId];
      }
      const targets = await this.scopeTargets(userId, txId, scope);
      for (const target of targets) {
        await this.deleteTransaction(userId, target.id);
      }
      return targets.map((t) => t.id);
    }

    /**
     * Substitui o grupo de divisão da linha âncora pelas linhas novas
     * (editar a divisão, ou recolher para lançamento único). Reusa os
     * ids existentes na ordem, cria os que faltam e soft-deleta os
     * que sobram. REST/local é linha a linha (mesma ressalva dos
     * grupos de parcelas); a validação da soma já veio da rota.
     */
    async replaceSplitGroup(
      userId: string,
      anchorId: string,
      lines: Array<Omit<Transaction, 'id'>>
    ): Promise<Transaction[]> {
      const data = await this.getUserData(userId);
      const anchor = data.transactions.find((t) => t.id === anchorId);
      if (!anchor) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      const members = anchor.splitGroupId
        ? data.transactions.filter(
            (t) => t.splitGroupId === anchor.splitGroupId
          )
        : [anchor];
      const saved: Transaction[] = [];
      for (let i = 0; i < lines.length; i++) {
        const existing = members[i];
        const line = lines[i]!;
        saved.push(
          existing
            ? await this.upsertTransaction(
                userId,
                { ...line, id: existing.id, externalId: existing.externalId },
                true
              )
            : await this.upsertTransaction(
                userId,
                { ...line, id: `tx_${crypto.randomUUID()}` },
                false
              )
        );
      }
      for (const surplus of members.slice(lines.length)) {
        await this.deleteTransaction(userId, surplus.id);
      }
      return saved;
    }

    /**
     * Ação em lote: delega para a implementação atômica
     * (bulkTransactionActionAtomic) — o caminho linha a linha antigo
     * sobrescrevia edição concorrente de outro aparelho.
     */
    async bulkTransactionAction(
      userId: string,
      ids: string[],
      action: 'delete' | 'recategorize' | 'paid' | 'pending',
      category?: string
    ): Promise<{ affectedIds: string[]; transactions: Transaction[] }> {
      const self = this as unknown as {
        bulkTransactionActionAtomic: (
          userId: string,
          ids: string[],
          action: 'delete' | 'recategorize' | 'paid' | 'pending',
          category?: string
        ) => Promise<{ affectedIds: string[]; transactions: Transaction[] }>;
      };
      return self.bulkTransactionActionAtomic(userId, ids, action, category);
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
