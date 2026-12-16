import { logError } from '../logError.ts';
import type { Transaction } from '../../src/types/lumen.ts';
import { purgeExpiredInList, restoreInList, softDeleteCutoffISO, softDeleteInList } from '../../src/utils/softDelete.ts';
import { DbHttpError, throwIfRestError, TRANSACTION_COLUMNS, mapRowToTransaction } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de transações: CRUD, bulk/importação, soft-delete e purge. */
export function withTransactions<TBase extends DbConstructor>(Base: TBase) {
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
          return data?.length ?? 0;
        }
        const data = this.getLocalData(userId);
        const { transactions, purged } = purgeExpiredInList(data.transactions, cutoff);
        if (purged > 0) {
          data.transactions = transactions;
          this.saveLocal();
        }
        return purged;
      } catch (err) {
        // Ex.: coluna deleted_at ainda não migrada no REST — a listagem
        // segue; o próximo ciclo tenta de novo.
        logError('Purge de transações excluídas falhou:', err);
        return 0;
      }
    }
    /* ---------------- TRANSACTIONS ---------------- */
    protected transactionPayload(userId: string, tx: Transaction) {
      return {
        id: tx.id,
        user_id: userId,
        title: tx.title,
        amount_cents: tx.amountCents,
        type: tx.type,
        category: tx.category,
        account_id: tx.accountId,
        target_account_id: tx.targetAccountId ?? null,
        card_id: tx.cardId ?? null,
        date: tx.date,
        status: tx.status,
        is_recurring: Boolean(tx.isRecurring),
        installment_current: tx.installmentCurrent ?? null,
        installment_total: tx.installmentTotal ?? null,
        notes: tx.notes ?? null,
        updated_at: new Date().toISOString(),
      };
    }

    async upsertTransaction(
      userId: string,
      tx: Transaction,
      isEdit: boolean
    ): Promise<Transaction> {
      if (this.isPostgresActive() && this.pool) {
        if (isEdit) {
          const res = await this.pool.query(
            `UPDATE public.lumen_transactions
             SET title = $1, amount_cents = $2, type = $3, category = $4, account_id = $5,
                 target_account_id = $6, card_id = $7, date = $8, status = $9,
                 is_recurring = $10, installment_current = $11, installment_total = $12, notes = $13, updated_at = NOW()
             WHERE id = $14 AND user_id = $15 AND deleted_at IS NULL`,
            [
              tx.title,
              tx.amountCents,
              tx.type,
              tx.category,
              tx.accountId,
              tx.targetAccountId ?? null,
              tx.cardId ?? null,
              tx.date,
              tx.status,
              Boolean(tx.isRecurring),
              tx.installmentCurrent ?? null,
              tx.installmentTotal ?? null,
              tx.notes ?? null,
              tx.id,
              userId,
            ]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Transação não encontrada.');
          }
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_transactions
             (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())`,
            [
              tx.id,
              userId,
              tx.title,
              tx.amountCents,
              tx.type,
              tx.category,
              tx.accountId,
              tx.targetAccountId ?? null,
              tx.cardId ?? null,
              tx.date,
              tx.status,
              Boolean(tx.isRecurring),
              tx.installmentCurrent ?? null,
              tx.installmentTotal ?? null,
              tx.notes ?? null,
            ]
          );
        }
        return tx;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = this.transactionPayload(userId, tx);
        if (isEdit) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_transactions')
            .update(payload)
            .eq('id', tx.id)
            .eq('user_id', userId)
            .is('deleted_at', null)
            .select('id');
          throwIfRestError(error, 'Erro ao atualizar transação');
          if (!data || data.length === 0) {
            throw new DbHttpError(404, 'Transação não encontrada.');
          }
        } else {
          const { error } = await this.supabaseAdmin
            .from('lumen_transactions')
            .insert(payload);
          throwIfRestError(error, 'Erro ao criar transação');
        }
        return tx;
      }

      const data = this.getLocalData(userId);
      if (isEdit) {
        if (!data.transactions.some((t) => t.id === tx.id && !t.deletedAt)) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
        data.transactions = data.transactions.map((t) => (t.id === tx.id ? tx : t));
      } else {
        data.transactions.unshift(tx);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return tx;
    }

    /** Inserção em lote atômica (transação no PG, insert único no REST). */
    async insertTransactionsBulk(
      userId: string,
      txs: Transaction[]
    ): Promise<Transaction[]> {
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          for (const tx of txs) {
            await client.query(
              `INSERT INTO public.lumen_transactions
               (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NOW())`,
              [
                tx.id,
                userId,
                tx.title,
                tx.amountCents,
                tx.type,
                tx.category,
                tx.accountId,
                tx.targetAccountId ?? null,
                tx.cardId ?? null,
                tx.date,
                tx.status,
                Boolean(tx.isRecurring),
                tx.installmentCurrent ?? null,
                tx.installmentTotal ?? null,
                tx.notes ?? null,
              ]
            );
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
        return txs;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .insert(txs.map((tx) => this.transactionPayload(userId, tx)));
        throwIfRestError(error, 'Erro ao importar lançamentos');
        return txs;
      }

      const data = this.getLocalData(userId);
      data.transactions = [...txs, ...data.transactions];
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return txs;
    }

    async toggleTransactionStatus(userId: string, txId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_transactions
           SET status = CASE WHEN status = 'paid' THEN 'pending' ELSE 'paid' END, updated_at = NOW()
           WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
          [txId, userId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .select('status')
          .eq('id', txId)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar transação');
        const [row] = data ?? [];
        if (!row) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
        const nextStatus = row.status === 'paid' ? 'pending' : 'paid';
        const updateRes = await this.supabaseAdmin
          .from('lumen_transactions')
          .update({ status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', txId)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .eq('status', row.status)
          .select('id');
        throwIfRestError(updateRes.error, 'Erro ao alternar status da transação');
        return;
      }

      const data = this.getLocalData(userId);
      if (!data.transactions.some((t) => t.id === txId && !t.deletedAt)) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      data.transactions = data.transactions.map((t) =>
        t.id === txId
          ? { ...t, status: t.status === 'paid' ? 'pending' : 'paid' }
          : t
      );
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    }

    /**
     * Soft delete: marca deleted_at em vez de apagar, para o Desfazer
     * restaurar o mesmo id. Idempotente — excluir de novo mantém o
     * deleted_at original (não estende a retenção) e id inexistente ou de
     * outro dono é no-op silencioso, como o DELETE antigo. O purge apaga
     * de vez após 30 dias; limpar dados/excluir conta ou cartão apaga de
     * verdade na hora, inclusive soft-deleted.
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
      if (this.isPostgresActive() && this.pool) {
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
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_transactions')
          .update({ deleted_at: null, updated_at: new Date().toISOString() })
          .eq('id', txId)
          .eq('user_id', userId)
          .select(TRANSACTION_COLUMNS);
        throwIfRestError(error, 'Erro ao restaurar transação');
        if (!data || data.length === 0) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
        return mapRowToTransaction(data[0] as Record<string, unknown>);
      }

      const data = this.getLocalData(userId);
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
