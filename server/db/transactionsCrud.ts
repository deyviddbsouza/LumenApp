import type { Transaction } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, isMissingColumnError } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { effectiveExternalId, withEffectiveExternalId, duplicateExternalIdError, isUniqueViolation, transactionPayload } from './transactionsShared.ts';
import { isSaneISODateString } from '../../src/utils/recurringOccurrences.ts';
import { isValidReconciledAt } from '../../src/utils/balanceAdjustment.ts';

/**
 * Integridade mínima de um lançamento, valendo para qualquer
 * chamador interno (não só a rota): data real na faixa sã de anos,
 * reconciledAt timestamp de verdade (400, não o 500 do banco) e
 * parcela coerente. `strict` (criação/edição direta) também barra
 * parcela atual sem total e transferência parcelada; o lote
 * (importação/geração) usa a versão branda para uma raiz legada
 * estranha não derrubar o carregamento inteiro ao gerar ocorrência.
 */
export function assertTransactionIntegrity(
  tx: Transaction,
  strict = true
): void {
  if (!isSaneISODateString(tx.date)) {
    throw new DbHttpError(400, 'Data do lançamento inválida.');
  }
  if (
    tx.reconciledAt !== undefined &&
    tx.reconciledAt !== null &&
    !isValidReconciledAt(tx.reconciledAt)
  ) {
    throw new DbHttpError(400, 'Data de conferência inválida.');
  }
  if (
    tx.recurrenceOccurrenceDate &&
    !isSaneISODateString(tx.recurrenceOccurrenceDate)
  ) {
    throw new DbHttpError(400, 'Data da ocorrência recorrente inválida.');
  }
  const current = tx.installmentCurrent;
  const total = tx.installmentTotal;
  if (
    current !== undefined &&
    total !== undefined &&
    (!Number.isInteger(current) ||
      !Number.isInteger(total) ||
      current < 1 ||
      total < 1 ||
      current > total)
  ) {
    throw new DbHttpError(
      400,
      'Parcela atual maior que o total de parcelas.'
    );
  }
  if (strict && current !== undefined && total === undefined) {
    throw new DbHttpError(
      400,
      'Parcela atual sem total de parcelas. Informe os dois ou nenhum.'
    );
  }
  if (strict && tx.type === 'transfer' && (current !== undefined || total !== undefined)) {
    throw new DbHttpError(400, 'Transferência não pode ser parcelada.');
  }
  if (tx.installmentGroupId && total !== undefined && total < 2) {
    // Grupo de verdade nasce da expansão (total >= 2, current
    // presente); grupo com total 1 é incoerente. Grupo sem números
    // é registro interno legado e não bloqueia edição/carregamento.
    throw new DbHttpError(
      400,
      'Grupo de parcelas incoerente: o total precisa ser pelo menos 2.'
    );
  }
}

/** Transações: CRUD (upsert e alternar status). */
export function withTransactionsCrud<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    async upsertTransaction(
      userId: string,
      inputTx: Transaction,
      isEdit: boolean
    ): Promise<Transaction> {
      assertTransactionIntegrity(inputTx);
      const tx = withEffectiveExternalId(inputTx);
      if (this.isPostgresActive() && this.pool) {
        try {
          if (isEdit) {
            const res = await this.pool.query(
              `UPDATE public.lumen_transactions
               SET title = $1, amount_cents = $2, type = $3, category = $4, account_id = $5,
                   target_account_id = $6, card_id = $7, date = $8, status = $9,
                   is_recurring = $10, installment_current = $11, installment_total = $12, installment_group_id = COALESCE($13, installment_group_id), notes = $14,
                   external_id = COALESCE($15, external_id), recurrence_source_id = COALESCE($16, recurrence_source_id), recurrence_occurrence_date = COALESCE($17, recurrence_occurrence_date), split_group_id = COALESCE($18, split_group_id), reconciled_at = COALESCE($19, reconciled_at), is_balance_adjustment = COALESCE($20, is_balance_adjustment), updated_at = NOW()
               WHERE id = $21 AND user_id = $22 AND deleted_at IS NULL`,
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
                tx.installmentGroupId ?? null,
                tx.notes ?? null,
                tx.externalId ?? null,
                tx.recurrenceSourceId ?? null,
                tx.recurrenceOccurrenceDate ?? null,
                tx.splitGroupId ?? null,
                tx.reconciledAt ?? null,
                tx.isBalanceAdjustment === undefined
                  ? null
                  : Boolean(tx.isBalanceAdjustment),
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
               (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, notes, external_id, recurrence_source_id, recurrence_occurrence_date, split_group_id, reconciled_at, is_balance_adjustment, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, NOW())`,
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
                tx.installmentGroupId ?? null,
                tx.notes ?? null,
                tx.externalId ?? null,
                tx.recurrenceSourceId ?? null,
                tx.recurrenceOccurrenceDate ?? null,
                tx.splitGroupId ?? null,
                tx.reconciledAt ?? null,
                Boolean(tx.isBalanceAdjustment),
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
        const admin = this.supabaseAdmin;
        const payload = transactionPayload(userId, tx);
        // Editar sem externalId preserva o FITID já gravado.
        if (isEdit && !tx.externalId) {
          delete (payload as Record<string, unknown>).external_id;
        }
        // Editar sem grupo preserva o vínculo já gravado.
        if (isEdit && !tx.installmentGroupId) {
          delete (payload as Record<string, unknown>).installment_group_id;
        }
        // Editar ocorrência gerada sem o vínculo preserva a chave de
        // idempotência já gravada (não regenera nem duplica).
        if (isEdit && !tx.recurrenceSourceId) {
          delete (payload as Record<string, unknown>).recurrence_source_id;
          delete (payload as Record<string, unknown>)
            .recurrence_occurrence_date;
        }
        // Editar sem grupo de divisão preserva o vínculo já gravado.
        if (isEdit && !tx.splitGroupId) {
          delete (payload as Record<string, unknown>).split_group_id;
        }
        // Editar sem reconciliação/ajuste preserva o já gravado
        // (o modal não manda esses campos; toggle/ajuste têm rota própria).
        if (isEdit && tx.reconciledAt === undefined) {
          delete (payload as Record<string, unknown>).reconciled_at;
        }
        if (isEdit && tx.isBalanceAdjustment === undefined) {
          delete (payload as Record<string, unknown>).is_balance_adjustment;
        }
        const attempt = (body: typeof payload) =>
          isEdit
            ? admin
                .from('lumen_transactions')
                .update(body)
                .eq('id', tx.id)
                .eq('user_id', userId)
                .is('deleted_at', null)
                .select('id')
            : admin.from('lumen_transactions').insert(body).select('id');
        let { data, error } = await attempt(payload);
        if (error && isMissingColumnError(error)) {
          // Migrações 011/012 pendentes: grava sem grupo/recorrência.
          const legacy = { ...payload } as Record<string, unknown>;
          delete legacy.installment_group_id;
          delete legacy.recurrence_source_id;
          delete legacy.recurrence_occurrence_date;
          delete legacy.split_group_id;
          delete legacy.reconciled_at;
          delete legacy.is_balance_adjustment;
          ({ data, error } = await attempt(legacy as typeof payload));
        }
        throwIfRestError(
          error,
          isEdit ? 'Erro ao atualizar transação' : 'Erro ao criar transação'
        );
        if (isEdit && (!data || data.length === 0)) {
          throw new DbHttpError(404, 'Transação não encontrada.');
        }
        return tx;
      }

      const data = this.getLocalData(userId);
      const existing = data.transactions.find((t) => t.id === tx.id && !t.deletedAt);
      if (isEdit && !existing) {
        throw new DbHttpError(404, 'Transação não encontrada.');
      }
      const saved: Transaction =
        isEdit && existing
          ? {
              ...tx,
              externalId: tx.externalId ?? effectiveExternalId(existing),
              installmentGroupId:
                tx.installmentGroupId ?? existing.installmentGroupId,
              recurrenceSourceId:
                tx.recurrenceSourceId ?? existing.recurrenceSourceId,
              recurrenceOccurrenceDate:
                tx.recurrenceOccurrenceDate ??
                existing.recurrenceOccurrenceDate,
              splitGroupId: tx.splitGroupId ?? existing.splitGroupId,
              reconciledAt: tx.reconciledAt ?? existing.reconciledAt,
              isBalanceAdjustment:
                tx.isBalanceAdjustment ?? existing.isBalanceAdjustment,
            }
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
        if (!updateRes.data || updateRes.data.length === 0) {
          // CAS perdeu: outro aparelho alternou/excluiu entre a
          // leitura e a escrita. 409 honesto em vez de fingir que
          // alternou (o cliente recarrega e mostra o estado real).
          throw new DbHttpError(
            409,
            'O lançamento mudou durante a operação. Tente de novo.'
          );
        }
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
