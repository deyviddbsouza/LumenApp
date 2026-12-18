import type { Account, CreditCard, Subscription } from '../../src/types/lumen.ts';
import { visibleTransactions } from '../../src/utils/softDelete.ts';
import { type UserFinancialData, DbHttpError, throwIfRestError, createEmptyUserData, TRANSACTION_COLUMNS, TRANSACTION_COLUMNS_NO_RECURRENCE, TRANSACTION_COLUMNS_LEGACY, isMissingColumnError, mapRowToTransaction, mapRowToCategory } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Leitura consolidada dos dados financeiros e limpeza total. */
export function withData<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- USER FINANCIAL DATA (ISOLATED BY userId) ---------------- */
    /**
     * Carrega e, antes de devolver, gera as ocorrências vencidas de
     * assinaturas/recorrentes (pendentes, idempotente). Se algo foi
     * gerado/avançado, recarrega para a resposta já vir coerente e
     * anexa o aviso transitório para a UI.
     */
    async getUserData(
      userId: string,
      todayISO?: string
    ): Promise<UserFinancialData> {
      const data = await this.loadUserDataRaw(userId);
      const generated = await this.generateDueOccurrences(
        userId,
        data,
        todayISO
      );
      if (!generated.attempted) return data;
      const fresh = await this.loadUserDataRaw(userId);
      if (generated.count > 0 || generated.capped) {
        fresh.generatedOccurrences = {
          count: generated.count,
          capped: generated.capped,
        };
      }
      return fresh;
    }

    private async loadUserDataRaw(
      userId: string
    ): Promise<UserFinancialData> {
      await this.purgeExpiredDeletedTransactions(userId);
      if (this.isPostgresActive() && this.pool) {
        const [accRes, cardRes, txRes, subRes, budRes, goalRes, catRes] = await Promise.all([
          this.pool.query(
            `SELECT id, name, institution, kind, initial_balance_cents, yield_label
             FROM public.lumen_accounts WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
          this.pool.query(
            `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network
             FROM public.lumen_credit_cards WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
          this.pool.query(
            `SELECT ${TRANSACTION_COLUMNS}
             FROM public.lumen_transactions
             WHERE user_id = $1 AND deleted_at IS NULL
             ORDER BY date DESC, created_at DESC`,
            [userId]
          ),
          this.pool.query(
            `SELECT id, name, category, amount_cents, billing_cycle, next_billing_date, billing_day, card_id, account_id, status
             FROM public.lumen_subscriptions WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
          this.pool.query(
            `SELECT id, category, limit_cents
             FROM public.lumen_budgets WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
          this.pool.query(
            `SELECT id, title, target_cents, current_cents, monthly_target_cents, target_date
             FROM public.lumen_goals WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
          this.pool.query(
            `SELECT id, name, kind, icon, created_at
             FROM public.lumen_categories WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
        ]);

        return {
          accounts: accRes.rows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            institution: String(r.institution),
            kind: r.kind,
            initialBalanceCents: Number(r.initial_balance_cents),
            yieldLabel: r.yield_label ? String(r.yield_label) : undefined,
          })),
          cards: cardRes.rows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            issuer: String(r.issuer),
            lastFour: String(r.last_four),
            limitCents: Number(r.limit_cents),
            closingDay: Number(r.closing_day),
            dueDay: Number(r.due_day),
            network: r.network,
          })),
          transactions: txRes.rows.map(mapRowToTransaction),
          subscriptions: subRes.rows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            category: String(r.category),
            amountCents: Number(r.amount_cents),
            billingCycle: r.billing_cycle,
            nextBillingDate: String(r.next_billing_date),
            billingDay: r.billing_day ? Number(r.billing_day) : undefined,
            cardId: r.card_id ? String(r.card_id) : undefined,
            accountId: r.account_id ? String(r.account_id) : undefined,
            status: r.status,
          })),
          budgets: budRes.rows.map((r) => ({
            id: String(r.id),
            category: String(r.category),
            limitCents: Number(r.limit_cents),
          })),
          goals: goalRes.rows.map((r) => ({
            id: String(r.id),
            title: String(r.title),
            targetCents: Number(r.target_cents),
            currentCents: Number(r.current_cents),
            monthlyTargetCents: Number(r.monthly_target_cents),
            targetDate: String(r.target_date),
          })),
          categories: catRes.rows.map(mapRowToCategory),
        };
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        // Pagina com .range() (PostgREST corta em 1.000 linhas) e propaga
        // erros em vez de devolver listas vazias silenciosamente.
        const fetchAll = async (
          table: string,
          columns: string,
          orderColumn: string,
          ascending: boolean,
          onlyVisibleTransactions = false
        ): Promise<Array<Record<string, unknown>>> => {
          const pageSize = 1000;
          const rows: Array<Record<string, unknown>> = [];
          for (let from = 0; ; from += pageSize) {
            let query = admin
              .from(table)
              .select(columns)
              .eq('user_id', userId);
            if (onlyVisibleTransactions) {
              // Soft delete: excluídos não aparecem em lista/saldo/fatura.
              query = query.is('deleted_at', null);
            }
            const { data, error } = await query
              .order(orderColumn, { ascending })
              .order('id', { ascending: true })
              .range(from, from + pageSize - 1);
            throwIfRestError(error, `Erro ao carregar ${table}`);
            const page = (data ?? []) as unknown as Array<Record<string, unknown>>;
            rows.push(...page);
            if (page.length < pageSize) break;
          }
          return rows;
        };

        // Categorias: tolera a tabela ainda não existir (migração 002
        // pendente) para o restante dos dados continuar carregando.
        const fetchCategories = async (): Promise<
          Array<Record<string, unknown>>
        > => {
          try {
            return await fetchAll(
              'lumen_categories',
              'id, name, kind, icon, created_at',
              'created_at',
              true
            );
          } catch (err) {
            if (
              err instanceof DbHttpError &&
              (err.code === 'PGRST205' || err.code === '42P01')
            ) {
              return [];
            }
            throw err;
          }
        };

        // Transações: só visíveis (deleted_at IS NULL). Se a migração 003
        // ainda não foi aplicada, a coluna não existe e o filtro falha —
        // nesse caso lista sem filtro (nenhum soft-deleted pode existir
        // ainda) em vez de derrubar o carregamento inteiro.
        const fetchTransactions = async (): Promise<
          Array<Record<string, unknown>>
        > => {
          try {
            return await fetchAll(
              'lumen_transactions',
              TRANSACTION_COLUMNS,
              'date',
              false,
              true
            );
          } catch (err) {
            if (!isMissingColumnError(err)) throw err;
            try {
              // Migração 012 pendente: sem as colunas de recorrência.
              return await fetchAll(
                'lumen_transactions',
                TRANSACTION_COLUMNS_NO_RECURRENCE,
                'date',
                false,
                true
              );
            } catch (err2) {
              if (!isMissingColumnError(err2)) throw err2;
              // Migração 003 (deleted_at) e/ou 011 pendentes: lista
              // sem filtro e sem as colunas novas.
              return fetchAll(
                'lumen_transactions',
                TRANSACTION_COLUMNS_LEGACY,
                'date',
                false
              );
            }
          }
        };

        // Assinaturas: billing_day (migração 012) com fallback.
        const fetchSubscriptions = async (): Promise<
          Array<Record<string, unknown>>
        > => {
          try {
            return await fetchAll(
              'lumen_subscriptions',
              'id, name, category, amount_cents, billing_cycle, next_billing_date, billing_day, card_id, account_id, status',
              'created_at',
              true
            );
          } catch (err) {
            if (!isMissingColumnError(err)) throw err;
            return fetchAll(
              'lumen_subscriptions',
              'id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status',
              'created_at',
              true
            );
          }
        };

        const [accRows, cardRows, txRows, subRows, budRows, goalRows, catRows] =
          await Promise.all([
            fetchAll(
              'lumen_accounts',
              'id, name, institution, kind, initial_balance_cents, yield_label',
              'created_at',
              true
            ),
            fetchAll(
              'lumen_credit_cards',
              'id, name, issuer, last_four, limit_cents, closing_day, due_day, network',
              'created_at',
              true
            ),
            fetchTransactions(),
            fetchSubscriptions(),
            fetchAll(
              'lumen_budgets',
              'id, category, limit_cents',
              'created_at',
              true
            ),
            fetchAll(
              'lumen_goals',
              'id, title, target_cents, current_cents, monthly_target_cents, target_date',
              'created_at',
              true
            ),
            fetchCategories(),
          ]);

        return {
          accounts: accRows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            institution: String(r.institution),
            kind: r.kind as Account['kind'],
            initialBalanceCents: Number(r.initial_balance_cents),
            yieldLabel: r.yield_label ? String(r.yield_label) : undefined,
          })),
          cards: cardRows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            issuer: String(r.issuer),
            lastFour: String(r.last_four),
            limitCents: Number(r.limit_cents),
            closingDay: Number(r.closing_day),
            dueDay: Number(r.due_day),
            network: r.network as CreditCard['network'],
          })),
          transactions: txRows.map(mapRowToTransaction),
          subscriptions: subRows.map((r) => ({
            id: String(r.id),
            name: String(r.name),
            category: String(r.category),
            amountCents: Number(r.amount_cents),
            billingCycle: r.billing_cycle as Subscription['billingCycle'],
            nextBillingDate: String(r.next_billing_date),
            billingDay: r.billing_day ? Number(r.billing_day) : undefined,
            cardId: r.card_id ? String(r.card_id) : undefined,
            accountId: r.account_id ? String(r.account_id) : undefined,
            status: r.status as Subscription['status'],
          })),
          budgets: budRows.map((r) => ({
            id: String(r.id),
            category: String(r.category),
            limitCents: Number(r.limit_cents),
          })),
          goals: goalRows.map((r) => ({
            id: String(r.id),
            title: String(r.title),
            targetCents: Number(r.target_cents),
            currentCents: Number(r.current_cents),
            monthlyTargetCents: Number(r.monthly_target_cents),
            targetDate: String(r.target_date),
          })),
          categories: catRows.map(mapRowToCategory),
        };
      }

      // Local: devolve cópia sem os soft-deleted (o armazenamento cru,
      // com deletedAt, fica em getLocalData para as mutações internas).
      const raw = this.getLocalData(userId);
      return { ...raw, transactions: visibleTransactions(raw.transactions) };
    }
    // "Limpar meus dados" apaga tudo de verdade, inclusive soft-deleted
    // (DELETE sem filtro de deleted_at nos três modos).
    async clearUserData(userId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(`DELETE FROM public.lumen_transactions WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_subscriptions WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_budgets WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_goals WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_categories WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_credit_cards WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_accounts WHERE user_id = $1`, [userId]);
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
        for (const table of [
          'lumen_transactions',
          'lumen_subscriptions',
          'lumen_budgets',
          'lumen_goals',
          'lumen_categories',
          'lumen_credit_cards',
          'lumen_accounts',
        ]) {
          const { error } = await this.supabaseAdmin
            .from(table)
            .delete()
            .eq('user_id', userId);
          throwIfRestError(error, `Erro ao limpar ${table}`);
        }
        return;
      }

      const db = this.loadLocal();
      db.dataByUser[userId] = createEmptyUserData();
      this.saveLocal();
    }
  };
}
