import { logError } from '../logError.ts';
import type { Transaction } from '../../src/types/lumen.ts';
import { purgeExpiredInList, restoreInList, softDeleteCutoffISO, softDeleteInList } from '../../src/utils/softDelete.ts';
import { DbHttpError, throwIfRestError, TRANSACTION_COLUMNS, mapRowToTransaction } from './shared.ts';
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
