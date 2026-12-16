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
     * Paga a fatura pelo LÍQUIDO exibido (getCardOpenInvoiceCents):
     * despesas pending vencidas (data <= hoje; parcelas futuras fora)
     * menos créditos/estornos pending vencidos do mesmo ciclo. Despesas
     * e créditos consumidos são baixados juntos (paid) numa transição
     * condicional — clique duplo/concorrente não paga duas vezes.
     *
     * Crédito maior que as despesas: nada é debitado (sem débito
     * negativo nem lançamento de pagamento); o excedente NÃO some —
     * vira um crédito pending novo no cartão ("Crédito de fatura"),
     * que abate o próximo ciclo. Retorna um pagamento sintético de
     * valor 0 (não persistido) nesse caso e no líquido exatamente 0.
     * Só créditos, sem despesa vencida: 400 como antes, créditos
     * continuam pending para o próximo ciclo.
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
      const buildRemainderCredit = (
        card: CreditCard,
        amountCents: number
      ): Transaction => ({
        id: `tx_${crypto.randomUUID()}`,
        title: `Crédito de fatura ${card.issuer} ${card.name}`,
        amountCents,
        type: 'income',
        category: 'Cartão de Crédito',
        accountId,
        cardId,
        date: todayISO,
        status: 'pending',
        notes: 'Saldo de crédito após pagamento da fatura.',
      });
      const netOf = (rows: Array<{ type: string; amountCents: number }>) =>
        rows.reduce(
          (sum, r) => sum + (r.type === 'expense' ? r.amountCents : -r.amountCents),
          0
        );
      const hasDueExpense = (rows: Array<{ type: string }>) =>
        rows.some((r) => r.type === 'expense');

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
          const r = cardRes.rows[0];
          const card: CreditCard = {
            id: String(r.id),
            name: String(r.name),
            issuer: String(r.issuer),
            lastFour: String(r.last_four),
            limitCents: Number(r.limit_cents),
            closingDay: Number(r.closing_day),
            dueDay: Number(r.due_day),
            network: r.network,
          };
          // Baixa despesas E créditos vencidos na mesma transição.
          const transitioned = await client.query(
            `UPDATE public.lumen_transactions
             SET status = 'paid', updated_at = NOW()
             WHERE user_id = $1 AND card_id = $2 AND type IN ('expense', 'income')
               AND status = 'pending' AND date <= $3 AND deleted_at IS NULL
             RETURNING type, amount_cents`,
            [userId, cardId, todayISO]
          );
          const settled = transitioned.rows.map((row) => ({
            type: String(row.type),
            amountCents: Number(row.amount_cents),
          }));
          if (!hasDueExpense(settled)) {
            // Sem despesa vencida nada foi cobrado; desfaz a baixa de
            // créditos isolados (continuam pending p/ o próximo ciclo).
            throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
          }
          const netCents = netOf(settled);
          const paymentTx = buildPayment(card, Math.max(0, netCents));
          if (netCents > 0) {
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
          } else if (netCents < 0) {
            const remainder = buildRemainderCredit(card, -netCents);
            await client.query(
              `INSERT INTO public.lumen_transactions (id, user_id, title, amount_cents, type, category, account_id, card_id, date, status, is_recurring, notes, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, $11, NOW())`,
              [
                remainder.id,
                userId,
                remainder.title,
                remainder.amountCents,
                remainder.type,
                remainder.category,
                remainder.accountId,
                remainder.cardId,
                remainder.date,
                remainder.status,
                remainder.notes,
              ]
            );
          }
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
        const r = cardRes.data[0] as Record<string, unknown>;
        const card: CreditCard = {
          id: String(r.id),
          name: String(r.name),
          issuer: String(r.issuer),
          lastFour: String(r.last_four),
          limitCents: Number(r.limit_cents),
          closingDay: Number(r.closing_day),
          dueDay: Number(r.due_day),
          network: r.network as CreditCard['network'],
        };
        const nowIso = new Date().toISOString();
        // Transição condicional pending->paid de despesas E créditos:
        // só as linhas retornadas foram liquidadas por ESTA requisição
        // (idempotência sem transação).
        const transitioned = await admin
          .from('lumen_transactions')
          .update({ status: 'paid', updated_at: nowIso })
          .eq('user_id', userId)
          .eq('card_id', cardId)
          .in('type', ['expense', 'income'])
          .eq('status', 'pending')
          .is('deleted_at', null)
          .lte('date', todayISO)
          .select('id, type, amount_cents');
        throwIfRestError(transitioned.error, 'Erro ao baixar fatura');
        const settledRows = transitioned.data ?? [];
        const settled = settledRows.map((row) => ({
          type: String(row.type),
          amountCents: Number(row.amount_cents),
        }));
        const revertSettled = async () => {
          if (settledRows.length === 0) return;
          await admin
            .from('lumen_transactions')
            .update({ status: 'pending', updated_at: new Date().toISOString() })
            .in(
              'id',
              settledRows.map((row) => String(row.id))
            )
            .eq('user_id', userId);
        };
        if (!hasDueExpense(settled)) {
          await revertSettled();
          throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
        }
        const netCents = netOf(settled);
        const paymentTx = buildPayment(card, Math.max(0, netCents));
        const toInsert =
          netCents > 0
            ? {
                id: paymentTx.id,
                user_id: userId,
                title: paymentTx.title,
                amount_cents: paymentTx.amountCents,
                type: paymentTx.type,
                category: paymentTx.category,
                account_id: paymentTx.accountId,
                card_id: null,
                date: paymentTx.date,
                status: paymentTx.status,
                is_recurring: false,
                notes: null,
                updated_at: nowIso,
              }
            : netCents < 0
              ? (() => {
                  const remainder = buildRemainderCredit(card, -netCents);
                  return {
                    id: remainder.id,
                    user_id: userId,
                    title: remainder.title,
                    amount_cents: remainder.amountCents,
                    type: remainder.type,
                    category: remainder.category,
                    account_id: remainder.accountId,
                    card_id: remainder.cardId ?? null,
                    date: remainder.date,
                    status: remainder.status,
                    is_recurring: false,
                    notes: remainder.notes ?? null,
                    updated_at: nowIso,
                  };
                })()
              : null;
        if (toInsert) {
          const insertRes = await admin
            .from('lumen_transactions')
            .insert(toInsert);
          if (insertRes.error) {
            // Compensação: devolve as linhas liquidadas para pending.
            await revertSettled();
            throwIfRestError(insertRes.error, 'Erro ao registrar pagamento da fatura');
          }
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
          (t.type === 'expense' || t.type === 'income') &&
          t.status === 'pending' &&
          t.date <= todayISO
      );
      if (!hasDueExpense(due)) {
        throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
      }
      const dueIds = new Set(due.map((t) => t.id));
      const netCents = netOf(due);
      const paymentTx = buildPayment(card, Math.max(0, netCents));
      const inserted: Transaction[] = [];
      if (netCents > 0) inserted.push(paymentTx);
      else if (netCents < 0) inserted.push(buildRemainderCredit(card, -netCents));
      data.transactions = [
        ...inserted,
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
