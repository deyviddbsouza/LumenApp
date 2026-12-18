import crypto from 'crypto';
import type { CreditCard, Transaction } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId } from './shared.ts';
import { getCardInvoiceSummary } from '../../src/utils/cardInvoiceCycle.ts';
import type { DbConstructor } from './base.ts';

/** Cartões: pagamento de fatura pelo líquido exibido. */
export function withCardsInvoice<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {

    /**
     * Paga a fatura pelo LÍQUIDO exibido (getCardOpenInvoiceCents),
     * pelo ciclo de fechamento/vencimento: só os lançamentos já
     * ocorridos até o ciclo atual (compra depois do fechamento é da
     * próxima fatura e fica fora; parcelas futuras também). Despesas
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
          // Ciclo atual pelo fechamento: lê os pendentes do cartão e
          // baixa só o conjunto da fatura atual (nunca o ciclo seguinte).
          const pendingRes = await client.query(
            `SELECT id, type, amount_cents, date::text AS date
             FROM public.lumen_transactions
             WHERE user_id = $1 AND card_id = $2 AND type IN ('expense', 'income')
               AND status = 'pending' AND deleted_at IS NULL
             FOR UPDATE`,
            [userId, cardId]
          );
          const summary = getCardInvoiceSummary(
            card,
            pendingRes.rows.map((row) => ({
              id: String(row.id),
              cardId,
              status: 'pending' as const,
              type: String(row.type) as 'expense' | 'income',
              amountCents: Number(row.amount_cents),
              date: String(row.date).slice(0, 10),
            })),
            todayISO
          );
          if (!summary.hasSettleExpense) {
            // Sem despesa da fatura atual nada é cobrado; créditos
            // isolados continuam pending p/ abater o próximo ciclo.
            throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
          }
          const transitioned = await client.query(
            `UPDATE public.lumen_transactions
             SET status = 'paid', updated_at = NOW()
             WHERE user_id = $1 AND id = ANY($2::text[])
               AND status = 'pending' AND deleted_at IS NULL
             RETURNING type, amount_cents`,
            [userId, summary.settleTransactionIds]
          );
          const settled = transitioned.rows.map((row) => ({
            type: String(row.type),
            amountCents: Number(row.amount_cents),
          }));
          if (settled.length !== summary.settleTransactionIds.length) {
            throw new DbHttpError(409, 'A fatura mudou durante o pagamento. Tente de novo.');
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
        // Ciclo atual pelo fechamento: lê os pendentes e baixa só o
        // conjunto da fatura atual (nunca compras do ciclo seguinte).
        const pendingRes = await admin
          .from('lumen_transactions')
          .select('id, type, amount_cents, date')
          .eq('user_id', userId)
          .eq('card_id', cardId)
          .in('type', ['expense', 'income'])
          .eq('status', 'pending')
          .is('deleted_at', null);
        throwIfRestError(pendingRes.error, 'Erro ao buscar fatura');
        const summary = getCardInvoiceSummary(
          card,
          (pendingRes.data ?? []).map((row) => ({
            id: String(row.id),
            cardId,
            status: 'pending' as const,
            type: String(row.type) as 'expense' | 'income',
            amountCents: Number(row.amount_cents),
            date: String(row.date).slice(0, 10),
          })),
          todayISO
        );
        if (!summary.hasSettleExpense) {
          throw new DbHttpError(400, 'Não há fatura em aberto para este cartão.');
        }
        // Transição condicional pending->paid só do conjunto do ciclo:
        // só as linhas retornadas foram liquidadas por ESTA requisição
        // (idempotência sem transação).
        const transitioned = await admin
          .from('lumen_transactions')
          .update({ status: 'paid', updated_at: nowIso })
          .eq('user_id', userId)
          .in('id', summary.settleTransactionIds)
          .eq('status', 'pending')
          .is('deleted_at', null)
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
        if (settledRows.length !== summary.settleTransactionIds.length) {
          await revertSettled();
          throw new DbHttpError(409, 'A fatura mudou durante o pagamento. Tente de novo.');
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
      const summary = getCardInvoiceSummary(card, data.transactions, todayISO);
      const settleIds = new Set(summary.settleTransactionIds);
      const due = data.transactions.filter((t) => settleIds.has(t.id));
      if (!summary.hasSettleExpense) {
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
