import { logError } from '../logError.ts';
import type { Transaction } from '../../src/types/lumen.ts';
import { purgeExpiredInList, restoreInList, softDeleteCutoffISO, softDeleteInList } from '../../src/utils/softDelete.ts';
import { DbHttpError, throwIfRestError, TRANSACTION_COLUMNS, isMissingColumnError, mapRowToTransaction } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { effectiveExternalId, duplicateExternalIdError, isUniqueViolation } from './transactionsShared.ts';

/** Transações: soft-delete, restauração e purge. */
export function withTransactionsDelete<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /**
     * Purge oportunista: apaga de vez transações soft-deleted além da
     * retenção (30 dias). Chamado ao listar, no máximo 1×/hora por usuário
     * nesta instância — sem cron. Falha de purge nunca quebra a listagem.
     */
    async purgeExpiredDeletedTransactions(userId: string): Promise<number> {
      const now = Date.now();
      const last = this.lastPurgeByUser.get(userId) ?? 0;
      if (now - last < 60 * 60 * 1000) return 0;
      this.lastPurgeByUser.set(userId, now);
      const cutoff = softDeleteCutoffISO(new Date(now));
      try {
        if (this.isPostgresActive() && this.pool) {
          const res = await this.pool.query(
            `DELETE FROM public.lumen_transactions
             WHERE user_id = $1 AND deleted_at IS NOT NULL AND deleted_at < $2`,
            [userId, cutoff]
          );
          await this.purgeExpiredDeletedAccountsCards(userId, cutoff);
          return res.rowCount ?? 0;
        }
        if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_transactions')
            .delete()
            .eq('user_id', userId)
            .not('deleted_at', 'is', null)
            .lt('deleted_at', cutoff)
            .select('id');
          throwIfRestError(error, 'Erro no purge de transações excluídas');
          await this.purgeExpiredDeletedAccountsCards(userId, cutoff);
          return data?.length ?? 0;
        }
        const data = this.getLocalData(userId);
        const { transactions, purged } = purgeExpiredInList(data.transactions, cutoff);
        data.transactions = transactions;
        await this.purgeExpiredDeletedAccountsCards(userId, cutoff);
        if (purged > 0) this.saveLocal();
        return purged;
      } catch (err) {
        // Ex.: coluna deleted_at ainda não migrada no REST — a listagem
        // segue; o próximo ciclo tenta de novo.
        logError('Purge de transações excluídas falhou:', err);
        return 0;
      }
    }
    /**
     * Purge de contas/cartões soft-deleted além da retenção: apaga a
     * conta/cartão e qualquer lançamento ainda vinculado (sem
     * órfãos) e desvincula assinaturas. Falha (ex.: pré-015) é
     * registrada e não quebra a listagem.
     */
    private async purgeExpiredDeletedAccountsCards(
      userId: string,
      cutoff: string
    ): Promise<void> {
      try {
        if (this.isPostgresActive() && this.pool) {
          const client = await this.pool.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              `DELETE FROM public.lumen_transactions WHERE user_id = $1 AND (
                 account_id IN (SELECT id FROM public.lumen_accounts WHERE user_id = $1 AND deleted_at < $2)
                 OR target_account_id IN (SELECT id FROM public.lumen_accounts WHERE user_id = $1 AND deleted_at < $2)
                 OR card_id IN (SELECT id FROM public.lumen_credit_cards WHERE user_id = $1 AND deleted_at < $2))`,
              [userId, cutoff]
            );
            await client.query(
              `UPDATE public.lumen_subscriptions SET account_id = NULL, updated_at = NOW()
               WHERE user_id = $1 AND account_id IN
                 (SELECT id FROM public.lumen_accounts WHERE user_id = $1 AND deleted_at < $2)`,
              [userId, cutoff]
            );
            await client.query(
              `UPDATE public.lumen_subscriptions SET card_id = NULL, updated_at = NOW()
               WHERE user_id = $1 AND card_id IN
                 (SELECT id FROM public.lumen_credit_cards WHERE user_id = $1 AND deleted_at < $2)`,
              [userId, cutoff]
            );
            await client.query(
              `DELETE FROM public.lumen_accounts WHERE user_id = $1 AND deleted_at < $2`,
              [userId, cutoff]
            );
            await client.query(
              `DELETE FROM public.lumen_credit_cards WHERE user_id = $1 AND deleted_at < $2`,
              [userId, cutoff]
            );
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
          return;
        }
        if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          const admin = this.supabaseAdmin;
          for (const table of ['lumen_accounts', 'lumen_credit_cards'] as const) {
            const { data: rows, error } = await admin
              .from(table)
              .select('id')
              .eq('user_id', userId)
              .not('deleted_at', 'is', null)
              .lt('deleted_at', cutoff);
            throwIfRestError(error, `Erro no purge de ${table}`);
            const ids = (rows ?? []).map((r) => String((r as { id: unknown }).id));
            for (const id of ids) {
              if (table === 'lumen_accounts') {
                const tx = await admin
                  .from('lumen_transactions')
                  .delete()
                  .eq('user_id', userId)
                  .or(`account_id.eq.${id},target_account_id.eq.${id}`);
                throwIfRestError(tx.error, 'Erro no purge de lançamentos da conta');
                const sub = await admin
                  .from('lumen_subscriptions')
                  .update({ account_id: null, updated_at: new Date().toISOString() })
                  .eq('user_id', userId)
                  .eq('account_id', id);
                throwIfRestError(sub.error, 'Erro ao desvincular assinaturas no purge');
              } else {
                const tx = await admin
                  .from('lumen_transactions')
                  .delete()
                  .eq('user_id', userId)
                  .eq('card_id', id);
                throwIfRestError(tx.error, 'Erro no purge de lançamentos do cartão');
                const sub = await admin
                  .from('lumen_subscriptions')
                  .update({ card_id: null, updated_at: new Date().toISOString() })
                  .eq('user_id', userId)
                  .eq('card_id', id);
                throwIfRestError(sub.error, 'Erro ao desvincular assinaturas no purge');
              }
              const del = await admin
                .from(table)
                .delete()
                .eq('id', id)
                .eq('user_id', userId);
              throwIfRestError(del.error, `Erro no purge de ${table}`);
            }
          }
          return;
        }
        const data = this.getLocalData(userId);
        const expiredAccounts = new Set(
          data.accounts
            .filter((a) => a.deletedAt && a.deletedAt < cutoff)
            .map((a) => a.id)
        );
        const expiredCards = new Set(
          data.cards
            .filter((c) => c.deletedAt && c.deletedAt < cutoff)
            .map((c) => c.id)
        );
        if (expiredAccounts.size === 0 && expiredCards.size === 0) return;
        data.transactions = data.transactions.filter(
          (t) =>
            !expiredAccounts.has(t.accountId) &&
            !(t.targetAccountId && expiredAccounts.has(t.targetAccountId)) &&
            !(t.cardId && expiredCards.has(t.cardId))
        );
        data.subscriptions = data.subscriptions.map((sub) => ({
          ...sub,
          accountId:
            sub.accountId && expiredAccounts.has(sub.accountId)
              ? undefined
              : sub.accountId,
          cardId:
            sub.cardId && expiredCards.has(sub.cardId) ? undefined : sub.cardId,
        }));
        data.accounts = data.accounts.filter((a) => !expiredAccounts.has(a.id));
        data.cards = data.cards.filter((c) => !expiredCards.has(c.id));
        this.saveLocal();
      } catch (err) {
        logError('Purge de contas/cartões excluídos falhou:', err);
      }
    }

    /**
     * Marca/desmarca "conferido com o extrato". Lançamento dividido:
     * o grupo inteiro (a linha do extrato é o total). Devolve as
     * linhas atualizadas; 404 se não existe/visível.
     */
    async setTransactionReconciled(
      userId: string,
      txId: string,
      reconciled: boolean
    ): Promise<Transaction[]> {
      const nowIso = reconciled ? new Date().toISOString() : null;
      if (this.isPostgresActive() && this.pool) {
        try {
          const res = await this.pool.query(
            `UPDATE public.lumen_transactions
             SET reconciled_at = $3, updated_at = NOW()
             WHERE user_id = $1 AND deleted_at IS NULL AND (
               id = $2 OR split_group_id = (
                 SELECT split_group_id FROM public.lumen_transactions
                 WHERE id = $2 AND user_id = $1 AND split_group_id IS NOT NULL))
             RETURNING ${TRANSACTION_COLUMNS}`,
            [userId, txId, nowIso]
          );
          if (res.rows.length === 0) {
            throw new DbHttpError(404, 'Transação não encontrada.');
          }
          return res.rows.map(mapRowToTransaction);
        } catch (err) {
          if (isMissingColumnError(err)) {
            throw new DbHttpError(
              409,
              'Conferência ainda não disponível neste servidor.'
            );
          }
          throw err;
        }
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const found = await admin
          .from('lumen_transactions')
          .select('id, split_group_id')
          .eq('id', txId)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .limit(1);
        throwIfRestError(found.error, 'Erro ao buscar transação');
        const row = (found.data ?? [])[0] as
          | { id: string; split_group_id?: string | null }
          | undefined;
        if (!row) throw new DbHttpError(404, 'Transação não encontrada.');
        let query = admin
          .from('lumen_transactions')
          .update({ reconciled_at: nowIso, updated_at: new Date().toISOString() })
          .eq('user_id', userId)
          .is('deleted_at', null);
        query = row.split_group_id
          ? query.eq('split_group_id', row.split_group_id)
          : query.eq('id', txId);
        const { data, error } = await query.select(TRANSACTION_COLUMNS);
        if (error && isMissingColumnError(error)) {
          throw new DbHttpError(
            409,
            'Conferência ainda não disponível neste servidor.'
          );
        }
        throwIfRestError(error, 'Erro ao marcar conferido');
        return ((data ?? []) as Array<Record<string, unknown>>).map(
          mapRowToTransaction
        );
      }
      const data = this.getLocalData(userId);
      const target = data.transactions.find((t) => t.id === txId && !t.deletedAt);
      if (!target) throw new DbHttpError(404, 'Transação não encontrada.');
      const updated: Transaction[] = [];
      data.transactions = data.transactions.map((t) => {
        const inGroup = target.splitGroupId
          ? t.splitGroupId === target.splitGroupId && !t.deletedAt
          : t.id === txId;
        if (!inGroup) return t;
        const next = { ...t, reconciledAt: nowIso ?? undefined };
        updated.push(next);
        return next;
      });
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return updated;
    }

    /* ---------------- TRANSACTIONS ---------------- */

    /**
     * Soft delete: marca deleted_at em vez de apagar, para o Desfazer
     * restaurar o mesmo id. Idempotente — excluir de novo mantém o
     * deleted_at original (não estende a retenção) e id inexistente ou de
     * outro dono é no-op silencioso, como o DELETE antigo. O purge apaga
     * de vez após 30 dias; limpar dados apaga de verdade na hora;
     * excluir conta/cartão também é soft delete em cascata (015).
     */
    async deleteTransaction(userId: string, txId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool.query(
          `UPDATE public.lumen_transactions
           SET deleted_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
          [txId, userId]
        );
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const nowIso = new Date().toISOString();
        const { error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .update({ deleted_at: nowIso, updated_at: nowIso })
          .eq('id', txId)
          .eq('user_id', userId)
          .is('deleted_at', null);
        throwIfRestError(error, 'Erro ao excluir transação');
        return;
      }

      const data = this.getLocalData(userId);
      const { transactions, changed } = softDeleteInList(data.transactions, txId);
      if (changed) {
        data.transactions = transactions;
        this.saveLocal();
      }

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        const nowIso = new Date().toISOString();
        await rls
          .from('lumen_transactions')
          .update({ deleted_at: nowIso, updated_at: nowIso })
          .eq('id', txId)
          .eq('user_id', userId)
          .is('deleted_at', null);
      }
    }

    /**
     * Desfaz o soft delete limpando deleted_at — mesmo id, mesmos
     * vínculos. Só o dono restaura: id inexistente ou de outro usuário
     * responde 404. Restaurar algo já visível é idempotente (devolve a
     * transação como está).
     */
    async restoreTransaction(userId: string, txId: string): Promise<Transaction> {
      // Excluído cujo FITID foi reimportado (nova cópia visível): restaurar
      // duplicaria o dinheiro — 409, a cópia visível continua valendo.
      if (this.isPostgresActive() && this.pool) {
        try {
          const res = await this.pool.query(
            `UPDATE public.lumen_transactions
             SET deleted_at = NULL, updated_at = NOW()
             WHERE id = $1 AND user_id = $2
             RETURNING ${TRANSACTION_COLUMNS}`,
            [txId, userId]
          );
          if (res.rows.length === 0) {
            throw new DbHttpError(404, 'Transação não encontrada.');
          }
          return mapRowToTransaction(res.rows[0]);
        } catch (err) {
          if (isUniqueViolation(err)) throw duplicateExternalIdError();
          throw err;
        }
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .update({ deleted_at: null, updated_at: new Date().toISOString() })
          .eq('id', txId)
          .eq('user_id', userId)
          .select(TRANSACTION_COLUMNS);
        // 23505 (FITID já reimportado) vira 409 em throwIfRestError.
        throwIfRestError(error, 'Erro ao restaurar transação');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
        return mapRowToTransaction(data[0] as Record<string, unknown>);
      }

      const data = this.getLocalData(userId);
      const target = data.transactions.find((t) => t.id === txId);
      if (target?.deletedAt) {
        const externalId = effectiveExternalId(target);
        if (
          externalId &&
          data.transactions.some(
            (t) =>
              t.id !== txId &&
              !t.deletedAt &&
              effectiveExternalId(t) === externalId
          )
        ) {
          throw duplicateExternalIdError();
        }
      }
      const { transactions, restored } = restoreInList(data.transactions, txId);
      if (!restored) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      data.transactions = transactions;
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls
          .from('lumen_transactions')
          .update({ deleted_at: null, updated_at: new Date().toISOString() })
          .eq('id', txId)
          .eq('user_id', userId);
      }
      return restored;
    }
  };
}
