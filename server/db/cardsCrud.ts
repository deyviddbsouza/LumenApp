import type { CreditCard } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId } from './shared.ts';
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
             WHERE id = $8 AND user_id = $9`,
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
          const { data, error } = await this.supabaseAdmin
            .from('lumen_credit_cards')
            .update(payload)
            .eq('id', card.id)
            .eq('user_id', userId)
            .select('id');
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
        if (!data.cards.some((c) => c.id === card.id)) {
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

    // Idem conta: excluir cartão apaga de vez os lançamentos dele,
    // inclusive soft-deleted.
    async deleteCard(userId: string, cardId: string): Promise<void> {
      assertSafeId(cardId, 'Cartão');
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
        return;
      }

      const data = this.getLocalData(userId);
      data.cards = data.cards.filter((c) => c.id !== cardId);
      data.transactions = data.transactions.filter((t) => t.cardId !== cardId);
      data.subscriptions = data.subscriptions.map((s) =>
        s.cardId === cardId ? { ...s, cardId: undefined } : s
      );
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls.from('lumen_credit_cards').delete().eq('id', cardId).eq('user_id', userId);
      }
    }
  };
}
