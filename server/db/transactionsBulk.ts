import type { Transaction } from '../../src/types/lumen.ts';
import {
  DbHttpError,
  throwIfRestError,
  isMissingColumnError,
  TRANSACTION_COLUMNS,
  mapRowToTransaction,
} from './shared.ts';
import type { DbConstructor } from './base.ts';
import { effectiveExternalId, withEffectiveExternalId, transactionPayload } from './transactionsShared.ts';
import { assertTransactionIntegrity } from './transactionsCrud.ts';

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
      // Valida o lote inteiro antes de inserir qualquer linha.
      for (const tx of inputTxs) assertTransactionIntegrity(tx, false);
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

    /**
     * Ação em lote (excluir/recategorizar/marcar paga/pendente) de
     * forma atômica por ação, substituindo o linha-a-linha antigo:
     *
     * - Uma única instrução de UPDATE por ação (PG: dentro de
     *   transação, com conferência de contagem e rollback; REST:
     *   um PATCH condicional por lote de até 100 ids — acima disso
     *   são lotes atômicos separados, porque ids na URL têm teto;
     *   atomicidade total acima de 100 ids exigiria RPC/migração).
     * - Só a coluna da ação é gravada (status/categoria/deleted_at):
     *   edição concorrente de título/valor/data em outro aparelho
     *   nunca é sobrescrita por uma cópia velha da linha inteira.
     * - Guardas repetidas no servidor: parcela em grupo fora;
     *   dividido só inteiro e nunca recategorizado. No PG/REST a
     *   guarda de grupo também vai na instrução quando a coluna
     *   existe, para não depender só do retrato lido antes.
     * - Idempotente: repetir marca o mesmo estado; ids repetidos
     *   contam uma vez. Linha que sumiu/excluiu no meio: PG desfaz
     *   tudo e responde 409; REST responde 409 com o lote já
     *   aplicado apenas nas linhas que ainda existiam (o cliente
     *   recarrega e mostra o estado real).
     */
    async bulkTransactionActionAtomic(
      userId: string,
      ids: string[],
      action: 'delete' | 'recategorize' | 'paid' | 'pending',
      category?: string
    ): Promise<{ affectedIds: string[]; transactions: Transaction[] }> {
      const uniqueIds = [...new Set(ids)];
      if (uniqueIds.length === 0 || uniqueIds.length > 500) {
        throw new DbHttpError(400, 'Ação em lote inválida.');
      }
      if (action === 'recategorize' && !category?.trim()) {
        throw new DbHttpError(400, 'Informe a nova categoria.');
      }
      const nextCategory =
        action === 'recategorize' ? category!.trim().slice(0, 80) : undefined;

      const validateTargets = (all: Transaction[]): Transaction[] => {
        const byId = new Map(all.map((t) => [t.id, t]));
        const targets = uniqueIds
          .map((id) => byId.get(id))
          .filter((t): t is Transaction => Boolean(t));
        if (targets.length === 0) {
          throw new DbHttpError(404, 'Nenhum lançamento encontrado.');
        }
        if (targets.some((t) => t.installmentGroupId)) {
          throw new DbHttpError(
            400,
            'Parcela de compra parcelada não entra em ação em lote.'
          );
        }
        const selected = new Set(uniqueIds);
        for (const target of targets) {
          if (!target.splitGroupId) continue;
          if (action === 'recategorize') {
            throw new DbHttpError(
              400,
              'Lançamento dividido não pode ser recategorizado em lote.'
            );
          }
          const members = all.filter(
            (t) => t.splitGroupId === target.splitGroupId && !t.deletedAt
          );
          if (members.some((member) => !selected.has(member.id))) {
            throw new DbHttpError(
              400,
              'Selecione todas as partes do lançamento dividido.'
            );
          }
        }
        return targets;
      };

      if (this.isPostgresActive() && this.pool) {
        const data = await this.getUserData(userId);
        const targets = validateTargets(data.transactions);
        const targetIds = targets.map((t) => t.id);
        const nowIso = new Date().toISOString();
        const setClause =
          action === 'delete'
            ? `deleted_at = $3, updated_at = NOW()`
            : action === 'recategorize'
              ? `category = $3, updated_at = NOW()`
              : `status = $3, updated_at = NOW()`;
        const setValue =
          action === 'delete' ? nowIso : action === 'recategorize' ? nextCategory : action;
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const runUpdate = (withGroupGuard: boolean) =>
            client.query(
              `UPDATE public.lumen_transactions
               SET ${setClause}
               WHERE user_id = $1 AND id = ANY($2::text[])
                 AND deleted_at IS NULL
                 ${withGroupGuard ? 'AND installment_group_id IS NULL' : ''}
                 ${withGroupGuard && action === 'recategorize' ? 'AND split_group_id IS NULL' : ''}
               RETURNING ${TRANSACTION_COLUMNS}`,
              [userId, targetIds, setValue]
            );
          let res;
          try {
            res = await runUpdate(true);
          } catch (err) {
            if (!isMissingColumnError(err)) throw err;
            // Migrações 011/013 pendentes: sem as colunas de grupo,
            // a guarda do retrato acima é a que existe. A transação
            // abortou no erro — reabre antes de repetir.
            await client.query('ROLLBACK');
            await client.query('BEGIN');
            res = await runUpdate(false);
          }
          if (res.rows.length !== targetIds.length) {
            await client.query('ROLLBACK');
            throw new DbHttpError(
              409,
              'Alguns lançamentos mudaram durante a ação em lote. Tente de novo.'
            );
          }
          await client.query('COMMIT');
          return {
            affectedIds: targetIds,
            transactions:
              action === 'delete' ? [] : res.rows.map(mapRowToTransaction),
          };
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const data = await this.getUserData(userId);
        const targets = validateTargets(data.transactions);
        const targetIds = targets.map((t) => t.id);
        const nowIso = new Date().toISOString();
        const patch: Record<string, unknown> =
          action === 'delete'
            ? { deleted_at: nowIso, updated_at: nowIso }
            : action === 'recategorize'
              ? { category: nextCategory, updated_at: nowIso }
              : { status: action, updated_at: nowIso };
        const updatedRows: Array<Record<string, unknown>> = [];
        let updatedCount = 0;
        for (let i = 0; i < targetIds.length; i += 100) {
          const chunk = targetIds.slice(i, i + 100);
          const attempt = (withGroupGuard: boolean, columns: string) => {
            let query = admin
              .from('lumen_transactions')
              .update(patch)
              .eq('user_id', userId)
              .in('id', chunk)
              .is('deleted_at', null);
            if (withGroupGuard) {
              query = query.is('installment_group_id', null);
              if (action === 'recategorize') {
                query = query.is('split_group_id', null);
              }
            }
            return query.select(columns);
          };
          let { data: rows, error } = await attempt(
            true,
            TRANSACTION_COLUMNS
          );
          if (error && isMissingColumnError(error)) {
            // Migrações pendentes: sem guarda de grupo e retorno só
            // com id (a contagem continua conferida).
            ({ data: rows, error } = await attempt(false, 'id'));
          }
          throwIfRestError(error, 'Erro na ação em lote');
          const page = (rows ?? []) as unknown as Array<
            Record<string, unknown>
          >;
          updatedCount += page.length;
          if (page.length > 0 && 'title' in page[0]!) {
            updatedRows.push(...page);
          }
        }
        if (updatedCount !== targetIds.length) {
          throw new DbHttpError(
            409,
            'Alguns lançamentos mudaram durante a ação em lote. Confira a lista e tente de novo.'
          );
        }
        return {
          affectedIds: targetIds,
          transactions:
            action === 'delete'
              ? []
              : updatedRows.length === targetIds.length
                ? updatedRows.map(mapRowToTransaction)
                : targets.map((t) =>
                    action === 'recategorize'
                      ? { ...t, category: nextCategory! }
                      : { ...t, status: action }
                  ),
        };
      }

      // Local: revalida sobre o estado cru atual e muta só o campo
      // da ação, sem await entre validar e aplicar (atômico no
      // processo, sem sobrescrever edição concorrente de outro campo).
      const local = this.getLocalData(userId);
      const targets = validateTargets(
        local.transactions.filter((t) => !t.deletedAt)
      );
      const targetIds = new Set(targets.map((t) => t.id));
      const nowIso = new Date().toISOString();
      const updated: Transaction[] = [];
      for (const tx of local.transactions) {
        if (!targetIds.has(tx.id) || tx.deletedAt) continue;
        if (action === 'delete') tx.deletedAt = nowIso;
        else if (action === 'recategorize') tx.category = nextCategory!;
        else tx.status = action;
        if (action !== 'delete') updated.push({ ...tx });
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return {
        affectedIds: targets.map((t) => t.id),
        transactions: updated,
      };
    }
  };
}
