import crypto from 'crypto';
import type { CreditCard, Transaction } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de cartões e serviço de pagamento de fatura. */
export function withCards<TBase extends DbConstructor>(Base: TBase) {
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

    /**
     * Paga a fatura de forma idempotente: só transiciona despesas pending
     * com data até hoje (parcelas futuras ficam de fora) e só insere o
     * pagamento se houve transição — clique duplo não paga duas vezes.
     */
    async payCardInvoice(
      userId: string,
      cardId: string,
      accountId: string,
      todayISO: string
    ): Promise<Transaction> {
      assertSafeId(cardId, 'Cartão');
      assertSafeId(accountId, 'Conta');
      const buildPayment = (card: CreditCard, amountCents: number): Transaction => ({
        id: `tx_${crypto.randomUUID()}`,
        title: `Pagamento Fatura ${card.issuer} ${card.name}`,
        amountCents,
        type: 'expense',
        category: 'Cartão de Crédito',
        accountId,
        date: todayISO,
        status: 'paid',
      });

      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const cardRes = await client.query(
            `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network
             FROM public.lumen_credit_cards WHERE id = $1 AND user_id = $2 FOR UPDATE`,
            [cardId, userId]
          );
          if (cardRes.rows.length === 0) {
            throw new DbHttpError(404, 'Cartão não encontrado.');
          }
          const accRes = await client.query(
            `SELECT id FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
            [accountId, userId]
          );
          if (accRes.rows.length === 0) {
            throw new DbHttpError(404, 'Conta pagadora não encontrada.');
          }
          const transitioned = await client.query(
            `UPDATE public.lumen_transactions
             SET status = 'paid', updated_at = NOW()
             WHERE user_id = $1 AND card_id = $2 AND type = 'expense'
               AND status = 'pending' AND date <= $3 AND deleted_at IS NULL
             RETURNING amount_cents`,
            [userId, cardId, todayISO]
          );
          if (transitioned.rows.length === 0) {
            throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
          }
          const openAmount = transitioned.rows.reduce(
            (sum, r) => sum + Number(r.amount_cents),
            0
          );
          const r = cardRes.rows[0];
          const paymentTx = buildPayment(
            {
              id: String(r.id),
              name: String(r.name),
              issuer: String(r.issuer),
              lastFour: String(r.last_four),
              limitCents: Number(r.limit_cents),
              closingDay: Number(r.closing_day),
              dueDay: Number(r.due_day),
              network: r.network,
            },
            openAmount
          );
          await client.query(
            `INSERT INTO public.lumen_transactions (id, user_id, title, amount_cents, type, category, account_id, date, status, is_recurring, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, NOW())`,
            [
              paymentTx.id,
              userId,
              paymentTx.title,
              paymentTx.amountCents,
              paymentTx.type,
              paymentTx.category,
              paymentTx.accountId,
              paymentTx.date,
              paymentTx.status,
            ]
          );
          await client.query('COMMIT');
          return paymentTx;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const cardRes = await admin
          .from('lumen_credit_cards')
          .select('id, name, issuer, last_four, limit_cents, closing_day, due_day, network')
          .eq('id', cardId)
          .eq('user_id', userId)
          .limit(1);
        throwIfRestError(cardRes.error, 'Erro ao buscar cartão');
        if (!cardRes.data || cardRes.data.length === 0) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
        const accRes = await admin
          .from('lumen_accounts')
          .select('id')
          .eq('id', accountId)
          .eq('user_id', userId)
          .limit(1);
        throwIfRestError(accRes.error, 'Erro ao buscar conta pagadora');
        if (!accRes.data || accRes.data.length === 0) {
          throw new DbHttpError(404, 'Conta pagadora não encontrada.');
        }
        const nowIso = new Date().toISOString();
        // Transição condicional pending->paid: só as linhas retornadas
        // foram pagas por ESTA requisição (idempotência sem transação).
        const transitioned = await admin
          .from('lumen_transactions')
          .update({ status: 'paid', updated_at: nowIso })
          .eq('user_id', userId)
          .eq('card_id', cardId)
          .eq('type', 'expense')
          .eq('status', 'pending')
          .is('deleted_at', null)
          .lte('date', todayISO)
          .select('id, amount_cents');
        throwIfRestError(transitioned.error, 'Erro ao baixar fatura');
        if (!transitioned.data || transitioned.data.length === 0) {
          throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
        }
        const openAmount = transitioned.data.reduce(
          (sum, r) => sum + Number(r.amount_cents),
          0
        );
        const r = cardRes.data[0] as Record<string, unknown>;
        const paymentTx = buildPayment(
          {
            id: String(r.id),
            name: String(r.name),
            issuer: String(r.issuer),
            lastFour: String(r.last_four),
            limitCents: Number(r.limit_cents),
            closingDay: Number(r.closing_day),
            dueDay: Number(r.due_day),
            network: r.network as CreditCard['network'],
          },
          openAmount
        );
        const insertRes = await admin.from('lumen_transactions').insert({
          id: paymentTx.id,
          user_id: userId,
          title: paymentTx.title,
          amount_cents: paymentTx.amountCents,
          type: paymentTx.type,
          category: paymentTx.category,
          account_id: paymentTx.accountId,
          date: paymentTx.date,
          status: paymentTx.status,
          is_recurring: false,
          updated_at: nowIso,
        });
        if (insertRes.error) {
          // Compensação: devolve as linhas baixadas para pending.
          await admin
            .from('lumen_transactions')
            .update({ status: 'pending', updated_at: new Date().toISOString() })
            .in(
              'id',
              transitioned.data.map((row) => String(row.id))
            )
            .eq('user_id', userId);
          throwIfRestError(insertRes.error, 'Erro ao registrar pagamento da fatura');
        }
        return paymentTx;
      }

      const data = this.getLocalData(userId);
      const card = data.cards.find((c) => c.id === cardId);
      if (!card) throw new DbHttpError(404, 'Cartão não encontrado.');
      if (!data.accounts.some((a) => a.id === accountId)) {
        throw new DbHttpError(404, 'Conta pagadora não encontrada.');
      }
      const due = data.transactions.filter(
        (t) =>
          !t.deletedAt &&
          t.cardId === cardId &&
          t.type === 'expense' &&
          t.status === 'pending' &&
          t.date <= todayISO
      );
      if (due.length === 0) {
        throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
      }
      const dueIds = new Set(due.map((t) => t.id));
      const paymentTx = buildPayment(
        card,
        due.reduce((sum, t) => sum + t.amountCents, 0)
      );
      data.transactions = [
        paymentTx,
        ...data.transactions.map((t) =>
          dueIds.has(t.id) ? { ...t, status: 'paid' as const } : t
        ),
      ];
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return paymentTx;
    }
  };
}
