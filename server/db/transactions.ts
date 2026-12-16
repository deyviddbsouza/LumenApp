import { logError } from '../logError.ts';
import type { Transaction } from '../../src/types/lumen.ts';
import { purgeExpiredInList, restoreInList, softDeleteCutoffISO, softDeleteInList } from '../../src/utils/softDelete.ts';
import { DbHttpError, throwIfRestError, TRANSACTION_COLUMNS, mapRowToTransaction } from './shared.ts';
import type { DbConstructor } from './base.ts';

/**
 * FITID efetivo: campo dedicado ou, em registros/clientes antigos, o
 * marcador "FITID:..." nas notas. É a chave de dedup da importação.
 */
function effectiveExternalId(tx: Transaction): string | undefined {
  return tx.externalId ?? tx.notes?.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255);
}

function withEffectiveExternalId(tx: Transaction): Transaction {
  const externalId = effectiveExternalId(tx);
  return externalId === tx.externalId ? tx : { ...tx, externalId };
}

function duplicateExternalIdError(): DbHttpError {
  return new DbHttpError(
    409,
    'Já existe um lançamento com este identificador externo.'
  );
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === '23505'
  );
}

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
        external_id: effectiveExternalId(tx) ?? null,
        updated_at: new Date().toISOString(),
      };
    }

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
        const payload = this.transactionPayload(userId, tx);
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
               (id, user_id, title, amount_cents, type, category, account_id, target_account_id, card_id, date, status, is_recurring, installment_current, installment_total, notes, external_id, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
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
                tx.notes ?? null,
                tx.externalId ?? null,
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
        const bulk = await admin
          .from('lumen_transactions')
          .insert(toInsert.map((tx) => this.transactionPayload(userId, tx)))
          .select('id');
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
            .insert(this.transactionPayload(userId, tx));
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
      const created = txs.filter((t) => {
        if (t.externalId && existingIds.has(t.externalId)) {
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
