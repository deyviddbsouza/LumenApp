import type { CreditCard } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId, isMissingColumnError, cascadeDeletedAt } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Cartões: CRUD. */
export function withCardsCrud<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- CARDS ---------------- */
    async upsertCard(
      userId: string,
      card: CreditCard,
      isEdit: boolean
    ): Promise<CreditCard> {
      if (this.isPostgresActive() && this.pool) {
        if (isEdit) {
          const res = await this.pool.query(
            `UPDATE public.lumen_credit_cards
             SET name = $1, issuer = $2, last_four = $3, limit_cents = $4, closing_day = $5, due_day = $6, network = $7, updated_at = NOW()
             WHERE id = $8 AND user_id = $9 AND deleted_at IS NULL`,
            [
              card.name,
              card.issuer,
              card.lastFour,
              card.limitCents,
              card.closingDay,
              card.dueDay,
              card.network,
              card.id,
              userId,
            ]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Cartão não encontrado.');
          }
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_credit_cards (id, user_id, name, issuer, last_four, limit_cents, closing_day, due_day, network, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
            [
              card.id,
              userId,
              card.name,
              card.issuer,
              card.lastFour,
              card.limitCents,
              card.closingDay,
              card.dueDay,
              card.network,
            ]
          );
        }
        return card;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = {
          id: card.id,
          user_id: userId,
          name: card.name,
          issuer: card.issuer,
          last_four: card.lastFour,
          limit_cents: card.limitCents,
          closing_day: card.closingDay,
          due_day: card.dueDay,
          network: card.network,
          updated_at: new Date().toISOString(),
        };
        if (isEdit) {
          // Só visível: editar excluída é 404 (fallback pré-015 sem a coluna).
          let attempt = await this.supabaseAdmin
            .from('lumen_credit_cards')
            .update(payload)
            .eq('id', card.id)
            .eq('user_id', userId)
            .is('deleted_at', null)
            .select('id');
          if (attempt.error && isMissingColumnError(attempt.error)) {
            attempt = await this.supabaseAdmin
              .from('lumen_credit_cards')
              .update(payload)
              .eq('id', card.id)
              .eq('user_id', userId)
              .select('id');
          }
          const { data, error } = attempt;
          throwIfRestError(error, 'Erro ao atualizar cartão');
          if (!data || data.length === 0) {
            throw new DbHttpError(404, 'Cartão não encontrado.');
          }
        } else {
          const { error } = await this.supabaseAdmin
            .from('lumen_credit_cards')
            .insert(payload);
          throwIfRestError(error, 'Erro ao criar cartão');
        }
        return card;
      }

      const data = this.getLocalData(userId);
      if (isEdit) {
        if (!data.cards.some((c) => c.id === card.id && !c.deletedAt)) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
        data.cards = data.cards.map((c) => (c.id === card.id ? card : c));
      } else {
        data.cards.push(card);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return card;
    }

    /**
     * Excluir cartão = soft delete em cascata (idem conta): marca o
     * cartão e os lançamentos dele com o mesmo deleted_at; Desfazer
     * restaura tudo com os mesmos ids (parcelas/splits inclusos,
     * pois são linhas do cartão). Assinaturas vinculadas mantêm o
     * vínculo e a geração pausa enquanto o cartão estiver
     * excluído. Purge após 30 dias. Pré-015: exclusão dura antiga.
     * Cartão marcado primeiro e timestamp reusado no retry: se a
     * cascata falhar no meio, repetir a exclusão completa os
     * lançamentos que faltaram com o mesmo deleted_at.
     */
    async deleteCard(userId: string, cardId: string): Promise<void> {
      assertSafeId(cardId, 'Cartão');
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const existing = await client.query(
            `SELECT deleted_at FROM public.lumen_credit_cards
             WHERE id = $1 AND user_id = $2 FOR UPDATE`,
            [cardId, userId]
          );
          if (existing.rows.length > 0) {
            let cascadeAt = existing.rows[0].deleted_at as
              | string
              | Date
              | null;
            if (!cascadeAt) {
              const maxDeleted = await client.query(
                `SELECT MAX(deleted_at) AS max_deleted
                 FROM public.lumen_transactions
                 WHERE user_id = $1 AND card_id = $2`,
                [userId, cardId]
              );
              cascadeAt = cascadeDeletedAt(
                maxDeleted.rows[0]?.max_deleted as string | Date | null
              );
              await client.query(
                `UPDATE public.lumen_credit_cards SET deleted_at = $3, updated_at = NOW()
                 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
                [cardId, userId, cascadeAt]
              );
            }
            await client.query(
              `UPDATE public.lumen_transactions SET deleted_at = $3, updated_at = NOW()
               WHERE user_id = $1 AND card_id = $2 AND deleted_at IS NULL`,
              [userId, cardId, cascadeAt]
            );
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          if (!isMissingColumnError(err)) throw err;
          await this.hardDeleteCard(userId, cardId);
        } finally {
          client.release();
        }
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const cascadeTransactions = async (cascadeAt: string) => {
          const tx = await admin
            .from('lumen_transactions')
            .update({ deleted_at: cascadeAt, updated_at: cascadeAt })
            .eq('user_id', userId)
            .eq('card_id', cardId)
            .is('deleted_at', null);
          throwIfRestError(tx.error, 'Erro ao excluir lançamentos do cartão');
        };
        const existing = await admin
          .from('lumen_credit_cards')
          .select('id, deleted_at')
          .eq('id', cardId)
          .eq('user_id', userId)
          .limit(1);
        if (existing.error && isMissingColumnError(existing.error)) {
          await this.hardDeleteCard(userId, cardId);
          return;
        }
        throwIfRestError(existing.error, 'Erro ao excluir cartão');
        const existingRow = (existing.data ?? [])[0] as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) return;
        if (existingRow.deleted_at) {
          await cascadeTransactions(String(existingRow.deleted_at));
          return;
        }
        const maxDeleted = await admin
          .from('lumen_transactions')
          .select('deleted_at')
          .eq('user_id', userId)
          .eq('card_id', cardId)
          .not('deleted_at', 'is', null)
          .order('deleted_at', { ascending: false })
          .limit(1);
        if (maxDeleted.error && isMissingColumnError(maxDeleted.error)) {
          await this.hardDeleteCard(userId, cardId);
          return;
        }
        throwIfRestError(maxDeleted.error, 'Erro ao excluir cartão');
        const nowIso = cascadeDeletedAt(
          (maxDeleted.data?.[0]?.deleted_at as string | undefined) ?? null
        );
        const card = await admin
          .from('lumen_credit_cards')
          .update({ deleted_at: nowIso, updated_at: nowIso })
          .eq('id', cardId)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .select('id, deleted_at');
        if (card.error && isMissingColumnError(card.error)) {
          await this.hardDeleteCard(userId, cardId);
          return;
        }
        throwIfRestError(card.error, 'Erro ao excluir cartão');
        if (card.data && card.data.length > 0) {
          await cascadeTransactions(nowIso);
        } else {
          const again = await admin
            .from('lumen_credit_cards')
            .select('deleted_at')
            .eq('id', cardId)
            .eq('user_id', userId)
            .limit(1);
          throwIfRestError(again.error, 'Erro ao excluir cartão');
          const deletedAt = (again.data ?? [])[0]?.deleted_at;
          if (deletedAt) await cascadeTransactions(String(deletedAt));
        }
        return;
      }

      const data = this.getLocalData(userId);
      const card = data.cards.find((c) => c.id === cardId);
      if (card) {
        const nowIso =
          card.deletedAt ??
          cascadeDeletedAt(
            data.transactions
              .filter((tx) => tx.deletedAt && tx.cardId === cardId)
              .map((tx) => tx.deletedAt as string)
              .sort()
              .at(-1) ?? null
          );
        card.deletedAt = nowIso;
        for (const tx of data.transactions) {
          if (!tx.deletedAt && tx.cardId === cardId) tx.deletedAt = nowIso;
        }
        this.saveLocal();
        await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      }
    }

    private async hardDeleteCard(userId: string, cardId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `DELETE FROM public.lumen_transactions WHERE user_id = $1 AND card_id = $2`,
            [userId, cardId]
          );
          await client.query(
            `UPDATE public.lumen_subscriptions SET card_id = NULL, updated_at = NOW() WHERE user_id = $1 AND card_id = $2`,
            [userId, cardId]
          );
          await client.query(
            `DELETE FROM public.lumen_credit_cards WHERE id = $1 AND user_id = $2`,
            [cardId, userId]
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
        const txDelete = await this.supabaseAdmin
          .from('lumen_transactions')
          .delete()
          .eq('user_id', userId)
          .eq('card_id', cardId);
        throwIfRestError(txDelete.error, 'Erro ao excluir transações do cartão');
        const subUpdate = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .update({ card_id: null, updated_at: new Date().toISOString() })
          .eq('user_id', userId)
          .eq('card_id', cardId);
        throwIfRestError(subUpdate.error, 'Erro ao desvincular assinaturas');
        const cardDelete = await this.supabaseAdmin
          .from('lumen_credit_cards')
          .delete()
          .eq('id', cardId)
          .eq('user_id', userId);
        throwIfRestError(cardDelete.error, 'Erro ao excluir cartão');
      }
    }

    /** Desfaz a exclusão do cartão e da cascata, mesmos ids. */
    async restoreCard(userId: string, cardId: string): Promise<CreditCard> {
      assertSafeId(cardId, 'Cartão');
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const res = await client.query(
            `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network, deleted_at
             FROM public.lumen_credit_cards WHERE id = $1 AND user_id = $2`,
            [cardId, userId]
          );
          const row = res.rows[0];
          if (!row) throw new DbHttpError(404, 'Cartão não encontrado.');
          if (row.deleted_at) {
            await client.query(
              `UPDATE public.lumen_transactions SET deleted_at = NULL, updated_at = NOW()
               WHERE user_id = $1 AND deleted_at = $2 AND card_id = $3`,
              [userId, row.deleted_at, cardId]
            );
            await client.query(
              `UPDATE public.lumen_credit_cards SET deleted_at = NULL, updated_at = NOW()
               WHERE id = $1 AND user_id = $2`,
              [cardId, userId]
            );
          }
          await client.query('COMMIT');
          return {
            id: String(row.id),
            name: String(row.name),
            issuer: String(row.issuer),
            lastFour: String(row.last_four),
            limitCents: Number(row.limit_cents),
            closingDay: Number(row.closing_day),
            dueDay: Number(row.due_day),
            network: row.network,
          };
        } catch (err) {
          await client.query('ROLLBACK');
          if (isMissingColumnError(err)) {
            throw new DbHttpError(404, 'Cartão não encontrado.');
          }
          throw err;
        } finally {
          client.release();
        }
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const { data, error } = await admin
          .from('lumen_credit_cards')
          .select('id, name, issuer, last_four, limit_cents, closing_day, due_day, network, deleted_at')
          .eq('id', cardId)
          .eq('user_id', userId)
          .limit(1);
        if (error && isMissingColumnError(error)) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
        throwIfRestError(error, 'Erro ao restaurar cartão');
        const row = (data ?? [])[0] as Record<string, unknown> | undefined;
        if (!row) throw new DbHttpError(404, 'Cartão não encontrado.');
        if (row.deleted_at) {
          const tx = await admin
            .from('lumen_transactions')
            .update({ deleted_at: null, updated_at: new Date().toISOString() })
            .eq('user_id', userId)
            .eq('deleted_at', String(row.deleted_at))
            .eq('card_id', cardId);
          throwIfRestError(tx.error, 'Erro ao restaurar lançamentos do cartão');
          const card = await admin
            .from('lumen_credit_cards')
            .update({ deleted_at: null, updated_at: new Date().toISOString() })
            .eq('id', cardId)
            .eq('user_id', userId);
          throwIfRestError(card.error, 'Erro ao restaurar cartão');
        }
        return {
          id: String(row.id),
          name: String(row.name),
          issuer: String(row.issuer),
          lastFour: String(row.last_four),
          limitCents: Number(row.limit_cents),
          closingDay: Number(row.closing_day),
          dueDay: Number(row.due_day),
          network: row.network as CreditCard['network'],
        };
      }

      const data = this.getLocalData(userId);
      const card = data.cards.find((c) => c.id === cardId);
      if (!card) throw new DbHttpError(404, 'Cartão não encontrado.');
      if (card.deletedAt) {
        const cascadeAt = card.deletedAt;
        delete card.deletedAt;
        for (const tx of data.transactions) {
          if (tx.deletedAt === cascadeAt && tx.cardId === cardId) {
            delete tx.deletedAt;
          }
        }
        this.saveLocal();
        await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      }
      const { deletedAt: _deletedAt, ...visible } = card;
      return visible;
    }
  };
}
