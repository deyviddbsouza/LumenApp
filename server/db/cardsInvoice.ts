import crypto from 'crypto';
import type { CreditCard, Transaction } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId, isMissingColumnError } from './shared.ts';
import { isSaneISODateString } from '../../src/utils/recurringOccurrences.ts';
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
      if (!isSaneISODateString(todayISO)) {
        throw new DbHttpError(400, 'Data do pagamento inválida.');
      }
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
        // deleted_at (015) pode não existir ainda: confere antes da
        // transação, porque coluna ausente dentro dela aborta tudo.
        const colRes = await this.pool.query(
          `SELECT table_name FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name = 'deleted_at'
             AND table_name IN ('lumen_credit_cards', 'lumen_accounts')`
        );
        const hasDeletedAt = new Set(
          colRes.rows.map((r) => String(r.table_name))
        );
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const cardRes = await client.query(
            `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network,
                    ${hasDeletedAt.has('lumen_credit_cards') ? 'deleted_at' : 'NULL AS deleted_at'}
             FROM public.lumen_credit_cards WHERE id = $1 AND user_id = $2 FOR UPDATE`,
            [cardId, userId]
          );
          if (cardRes.rows.length === 0 || cardRes.rows[0].deleted_at) {
            throw new DbHttpError(404, 'Cartão não encontrado.');
          }
          const accRes = await client.query(
            `SELECT id, ${hasDeletedAt.has('lumen_accounts') ? 'deleted_at' : 'NULL AS deleted_at'}
             FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
            [accountId, userId]
          );
          // Conta soft-deleted não debita: o pagamento nasceria
          // órfão numa conta invisível (saldo some da tela).
          if (accRes.rows.length === 0 || accRes.rows[0].deleted_at) {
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
        // Cartão/conta soft-deleted não paga nem debita (fallback
        // pré-015 sem a coluna deleted_at).
        const fetchVisibleRow = async (
          table: string,
          columns: string,
          id: string,
          label: string
        ): Promise<Record<string, unknown> | null> => {
          type RowResult = {
            data: Array<Record<string, unknown>> | null;
            error: { code?: string; message?: string } | null;
          };
          let attempt = (await admin
            .from(table)
            .select(`${columns}, deleted_at`)
            .eq('id', id)
            .eq('user_id', userId)
            .limit(1)) as unknown as RowResult;
          if (attempt.error && isMissingColumnError(attempt.error)) {
            attempt = (await admin
              .from(table)
              .select(columns)
              .eq('id', id)
              .eq('user_id', userId)
              .limit(1)) as unknown as RowResult;
          }
          throwIfRestError(attempt.error, `Erro ao buscar ${label}`);
          const row = (attempt.data ?? [])[0] as
            | Record<string, unknown>
            | undefined;
          if (!row || row.deleted_at) return null;
          return row;
        };
        const cardRow = await fetchVisibleRow(
          'lumen_credit_cards',
          'id, name, issuer, last_four, limit_cents, closing_day, due_day, network',
          cardId,
          'cartão'
        );
        if (!cardRow) {
          throw new DbHttpError(404, 'Cartão não encontrado.');
        }
        const accountRow = await fetchVisibleRow(
          'lumen_accounts',
          'id',
          accountId,
          'conta pagadora'
        );
        if (!accountRow) {
          throw new DbHttpError(404, 'Conta pagadora não encontrada.');
        }
        const r = cardRow;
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
        // Pagina com .range(): sem isso o PostgREST corta em 1.000
        // linhas e fatura maior que isso liquidaria parcial,
        // cobrando menos que o exibido e deixando o resto aberto.
        const pendingRows: Array<Record<string, unknown>> = [];
        for (let from = 0; ; from += 1000) {
          const pendingRes = await admin
            .from('lumen_transactions')
            .select('id, type, amount_cents, date')
            .eq('user_id', userId)
            .eq('card_id', cardId)
            .in('type', ['expense', 'income'])
            .eq('status', 'pending')
            .is('deleted_at', null)
            .order('id', { ascending: true })
            .range(from, from + 999);
          throwIfRestError(pendingRes.error, 'Erro ao buscar fatura');
          const page = (pendingRes.data ?? []) as Array<
            Record<string, unknown>
          >;
          pendingRows.push(...page);
          if (page.length < 1000) break;
        }
        const summary = getCardInvoiceSummary(
          card,
          pendingRows.map((row) => ({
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
        // (idempotência sem transação). Em lotes de 200 ids: um
        // .in() único com >1.000 ids estoura o retorno do PostgREST
        // (e a URL), e a conferência de contagem falharia sempre.
        const settledRows: Array<Record<string, unknown>> = [];
        const revertSettled = async (): Promise<boolean> => {
          // Reverte só o que ESTA requisição baixou (status paid +
          // updated_at do claim) e devolve se conseguiu — erro de
          // reversão nunca é ignorado em silêncio.
          let ok = true;
          for (let i = 0; i < settledRows.length; i += 200) {
            const chunk = settledRows.slice(i, i + 200);
            const { error } = await admin
              .from('lumen_transactions')
              .update({
                status: 'pending',
                updated_at: new Date().toISOString(),
              })
              .in(
                'id',
                chunk.map((row) => String(row.id))
              )
              .eq('user_id', userId)
              .eq('status', 'paid')
              .eq('updated_at', nowIso);
            if (error) ok = false;
          }
          return ok;
        };
        const revertOrThrow = async () => {
          if (!(await revertSettled())) {
            throw new DbHttpError(
              500,
              'Não foi possível reverter a baixa da fatura. Confira os lançamentos do cartão antes de tentar pagar de novo.'
            );
          }
        };
        for (
          let i = 0;
          i < summary.settleTransactionIds.length;
          i += 200
        ) {
          const chunk = summary.settleTransactionIds.slice(i, i + 200);
          const transitioned = await admin
            .from('lumen_transactions')
            .update({ status: 'paid', updated_at: nowIso })
            .eq('user_id', userId)
            .in('id', chunk)
            .eq('status', 'pending')
            .is('deleted_at', null)
            .select('id, type, amount_cents');
          if (transitioned.error) {
            await revertOrThrow();
            throwIfRestError(transitioned.error, 'Erro ao baixar fatura');
          }
          settledRows.push(
            ...((transitioned.data ?? []) as Array<
              Record<string, unknown>
            >)
          );
        }
        const settled = settledRows.map((row) => ({
          type: String(row.type),
          amountCents: Number(row.amount_cents),
        }));
        if (settledRows.length !== summary.settleTransactionIds.length) {
          await revertOrThrow();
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
            // Compensação: devolve as linhas liquidadas para
            // pending; se nem isso der, o erro diz para conferir
            // antes de pagar de novo (não finge que nada aconteceu).
            await revertOrThrow();
            throwIfRestError(insertRes.error, 'Erro ao registrar pagamento da fatura');
          }
        }
        return paymentTx;
      }

      const data = this.getLocalData(userId);
      const card = data.cards.find((c) => c.id === cardId && !c.deletedAt);
      if (!card) throw new DbHttpError(404, 'Cartão não encontrado.');
      if (!data.accounts.some((a) => a.id === accountId && !a.deletedAt)) {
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
