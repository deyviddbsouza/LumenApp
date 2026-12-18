import type { Transaction } from '../../src/types/lumen.ts';
import { throwIfRestError, isMissingColumnError } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { effectiveExternalId, withEffectiveExternalId, transactionPayload } from './transactionsShared.ts';

/** Transações: inserção em lote da importação (dedup por externalId). */
export function withTransactionsBulk<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /**
     * Inserção em lote da importação. Lançamento com externalId (FITID)
     * já existente visível — ou repetido dentro do lote — é IGNORADO,
     * não duplica nem derruba o lote: é o que torna duas importações
     * simultâneas do mesmo extrato seguras. Sem externalId, comporta-se
     * como antes (insere tudo). Devolve criados e ignorados.
     */
    async insertTransactionsBulk(
      userId: string,
      inputTxs: Transaction[]
    ): Promise<{ created: Transaction[]; skipped: number }> {
      const seenInBatch = new Set<string>();
      const txs: Transaction[] = [];
      let skipped = 0;
      for (const input of inputTxs) {
        const tx = withEffectiveExternalId(input);
        if (tx.externalId) {
          if (seenInBatch.has(tx.externalId)) {
            skipped += 1;
            continue;
          }
          seenInBatch.add(tx.externalId);
        }
        txs.push(tx);
      }
      if (txs.length === 0) return { created: [], skipped };

      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const created: Transaction[] = [];
          for (const tx of txs) {
            const res = await client.query(
              `INSERT INTO public.lumen_transactions
               (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, installment_group_id, notes, external_id, recurrence_source_id, recurrence_occurrence_date, split_group_id, reconciled_at, is_balance_adjustment, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, NOW())
               ON CONFLICT DO NOTHING
               RETURNING id`,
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
            if ((res.rowCount ?? 0) > 0) created.push(tx);
            else skipped += 1;
          }
          await client.query('COMMIT');
          return { created, skipped };
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        // Pré-filtra os FITIDs já visíveis; o índice único parcial não
        // pode ser alvo de ON CONFLICT via PostgREST (sem predicado),
        // então uma corrida residual cai no insert linha a linha abaixo.
        const externalIds = txs
          .map((t) => t.externalId)
          .filter((id): id is string => Boolean(id));
        let toInsert = txs;
        if (externalIds.length > 0) {
          const existing = await admin
            .from('lumen_transactions')
            .select('external_id')
            .eq('user_id', userId)
            .is('deleted_at', null)
            .in('external_id', externalIds);
          throwIfRestError(existing.error, 'Erro ao importar lançamentos');
          const existingIds = new Set(
            (existing.data ?? []).map((r) => String(r.external_id))
          );
          toInsert = txs.filter((t) => {
            if (t.externalId && existingIds.has(t.externalId)) {
              skipped += 1;
              return false;
            }
            return true;
          });
        }
        if (toInsert.length === 0) return { created: [], skipped };
        let bulk = await admin
          .from('lumen_transactions')
          .insert(toInsert.map((tx) => transactionPayload(userId, tx)))
          .select('id');
        if (bulk.error && isMissingColumnError(bulk.error)) {
          // Migrações 011/012 pendentes: insere sem grupo/recorrência.
          bulk = await admin
            .from('lumen_transactions')
            .insert(
              toInsert.map((tx) => {
                const payload = transactionPayload(userId, tx) as Record<
                  string,
                  unknown
                >;
                delete payload.installment_group_id;
                delete payload.recurrence_source_id;
                delete payload.recurrence_occurrence_date;
                delete payload.split_group_id;
                delete payload.reconciled_at;
                delete payload.is_balance_adjustment;
                return payload;
              })
            )
            .select('id');
        }
        if (!bulk.error) {
          const insertedIds = new Set((bulk.data ?? []).map((r) => String(r.id)));
          return {
            created: toInsert.filter((t) => insertedIds.has(t.id)),
            skipped,
          };
        }
        if (bulk.error.code !== '23505') {
          throwIfRestError(bulk.error, 'Erro ao importar lançamentos');
        }
        // Corrida: outra importação inseriu parte do lote entre a
        // pré-checagem e o insert. Linha a linha, conflito = ignorado.
        const created: Transaction[] = [];
        for (const tx of toInsert) {
          const { error } = await admin
            .from('lumen_transactions')
            .insert(transactionPayload(userId, tx));
          if (!error) {
            created.push(tx);
          } else if (error.code === '23505') {
            skipped += 1;
          } else {
            throwIfRestError(error, 'Erro ao importar lançamentos');
          }
        }
        return { created, skipped };
      }

      const data = this.getLocalData(userId);
      const existingIds = new Set(
        data.transactions
          .filter((t) => !t.deletedAt)
          .map((t) => effectiveExternalId(t))
          .filter((id): id is string => Boolean(id))
      );
      // Id determinístico e chave de ocorrência valem inclusive sobre
      // soft-deleted: excluir o gerado não o regenera.
      const existingTxIds = new Set(data.transactions.map((t) => t.id));
      const existingOccurrences = new Set(
        data.transactions
          .filter((t) => t.recurrenceSourceId && t.recurrenceOccurrenceDate)
          .map((t) => `${t.recurrenceSourceId}|${t.recurrenceOccurrenceDate}`)
      );
      const created = txs.filter((t) => {
        if (t.externalId && existingIds.has(t.externalId)) {
          skipped += 1;
          return false;
        }
        if (existingTxIds.has(t.id)) {
          skipped += 1;
          return false;
        }
        if (
          t.recurrenceSourceId &&
          t.recurrenceOccurrenceDate &&
          existingOccurrences.has(
            `${t.recurrenceSourceId}|${t.recurrenceOccurrenceDate}`
          )
        ) {
          skipped += 1;
          return false;
        }
        return true;
      });
      data.transactions = [...created, ...data.transactions];
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return { created, skipped };
    }
  };
}
