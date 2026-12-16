import type { Transaction } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { effectiveExternalId, withEffectiveExternalId, duplicateExternalIdError, isUniqueViolation, transactionPayload } from './transactionsShared.ts';

/** Transações: CRUD (upsert e alternar status). */
export function withTransactionsCrud<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    async upsertTransaction(
      userId: string,
      inputTx: Transaction,
      isEdit: boolean
    ): Promise<Transaction> {
      const tx = withEffectiveExternalId(inputTx);
      if (this.isPostgresActive() && this.pool) {
        try {
          if (isEdit) {
            const res = await this.pool.query(
              `UPDATE public.lumen_transactions
               SET title = $1, amount_cents = $2, type = $3, category = $4, account_id = $5,
                   target_account_id = $6, card_id = $7, date = $8, status = $9,
                   is_recurring = $10, installment_current = $11, installment_total = $12, notes = $13,
                   external_id = COALESCE($14, external_id), updated_at = NOW()
               WHERE id = $15 AND user_id = $16 AND deleted_at IS NULL`,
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
                tx.externalId ?? null,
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
               (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, external_id, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())`,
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
                tx.externalId ?? null,
              ]
            );
          }
        } catch (err) {
          if (isUniqueViolation(err)) throw duplicateExternalIdError();
          throw err;
        }
        return tx;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = transactionPayload(userId, tx);
        if (isEdit) {
          // Editar sem externalId preserva o FITID já gravado.
          if (!tx.externalId) delete (payload as Record<string, unknown>).external_id;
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
      const existing = data.transactions.find((t) => t.id === tx.id && !t.deletedAt);
      if (isEdit && !existing) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      const saved: Transaction =
        isEdit && existing && !tx.externalId
          ? { ...tx, externalId: effectiveExternalId(existing) }
          : tx;
      if (saved.externalId) {
        const duplicate = data.transactions.some(
          (t) =>
            t.id !== saved.id &&
            !t.deletedAt &&
            effectiveExternalId(t) === saved.externalId
        );
        if (duplicate) throw duplicateExternalIdError();
      }
      if (isEdit) {
        data.transactions = data.transactions.map((t) =>
          t.id === saved.id ? saved : t
        );
      } else {
        data.transactions.unshift(saved);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return saved;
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
  };
}
