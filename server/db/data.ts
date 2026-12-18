import crypto from 'node:crypto';
import type {
  Account,
  CreditCard,
  Subscription,
  Transaction,
} from '../../src/types/lumen.ts';
import { visibleTransactions } from '../../src/utils/softDelete.ts';
import {
  collectExistingOccurrences,
  existingOccurrencesForRoot,
  planRecurringTransactionOccurrences,
  planSubscriptionOccurrences,
  selectRecurringRoots,
} from '../../src/utils/recurringOccurrences.ts';
import { serverTodayISO } from './recurringOccurrences.ts';
import { type UserFinancialData, DbHttpError, throwIfRestError, createEmptyUserData, TRANSACTION_COLUMNS, TRANSACTION_COLUMNS_NO_RECONCILED, TRANSACTION_COLUMNS_NO_SPLIT, TRANSACTION_COLUMNS_NO_RECURRENCE, TRANSACTION_COLUMNS_LEGACY, isMissingColumnError, mapRowToTransaction, mapRowToCategory, mapRowToBudget, mapRowToGoal, mapRowToGoalContribution } from './shared.ts';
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
      if (
        generated.count > 0 ||
        generated.capped ||
        generated.skippedBacklog > 0
      ) {
        fresh.generatedOccurrences = {
          count: generated.count,
          capped: generated.capped,
          skippedBacklog: generated.skippedBacklog,
        };
      }
      return fresh;
    }


    /* ---------------- VERSÃO BARATA PARA SYNC (ETag) ---------------- */
    /**
     * Versão dos dados do usuário sem baixar o histórico: por tabela,
     * contagem de linhas + `updated_at` máximo (toda escrita do app
     * mantém `updated_at`; exclusão dura muda a contagem; soft delete
     * e restauração atualizam `updated_at` e a contagem inclui os
     * excluídos). O sync de 10s manda `If-None-Match` e recebe 304
     * sem corpo quando nada mudou — economia de transferência e de
     * leitura completa no Supabase (restam sondas pequenas por
     * tabela). Correção acima de economia: qualquer dúvida (erro,
     * coluna/tabela ausente) devolve null e a rota carrega tudo.
     *
     * `generationDue`: há ocorrência de assinatura/recorrente vencida
     * para gerar no carregamento — nesse caso 304 é proibido, porque
     * gerar é efeito do GET /api/data. A sonda olha só assinaturas e
     * o subconjunto recorrente das transações, com os mesmos
     * planejadores da geração.
     *
     * Ressalva conhecida: o purge de soft-deleted >30 dias é
     * oportunista no carregamento completo; com 304 ele espera a
     * próxima mudança (o excluído já está invisível; nada muda na
     * tela).
     */
    async getUserDataVersion(
      userId: string
    ): Promise<{ version: string; generationDue: boolean } | null> {
      try {
        const today = serverTodayISO();
        const tables = [
          'lumen_accounts',
          'lumen_credit_cards',
          'lumen_goal_contributions',
          'lumen_transactions',
          'lumen_subscriptions',
          'lumen_budgets',
          'lumen_goals',
          'lumen_categories',
        ] as const;
        let parts: string[] = [];
        let subscriptions: Subscription[] = [];
        let recurringSubset: Transaction[] = [];

        if (this.isPostgresActive() && this.pool) {
          const union = tables
            .map(
              (t) =>
                `SELECT '${t}' AS t, COUNT(*)::bigint AS c, MAX(updated_at) AS m FROM public.${t} WHERE user_id = $1`
            )
            .join(' UNION ALL ');
          const [aggRes, subRes, recRes] = await Promise.all([
            this.pool.query(union, [userId]),
            this.pool.query(
              `SELECT id, status, next_billing_date, billing_day, billing_cycle
               FROM public.lumen_subscriptions WHERE user_id = $1`,
              [userId]
            ),
            this.pool.query(
              `SELECT id, title, type, category, account_id, target_account_id,
                      card_id, date, is_recurring, installment_total,
                      recurrence_source_id, recurrence_occurrence_date
               FROM public.lumen_transactions
               WHERE user_id = $1
                 AND (is_recurring = TRUE OR recurrence_source_id IS NOT NULL)`,
              [userId]
            ),
          ]);
          const byTable = new Map(
            aggRes.rows.map((r) => [
              String(r.t),
              `${Number(r.c)}:${r.m ? new Date(r.m).toISOString() : '-'}`,
            ])
          );
          parts = tables.map((t) => `${t}=${byTable.get(t) ?? '?'}`);
          subscriptions = subRes.rows.map(
            (r) =>
              ({
                id: String(r.id),
                status: r.status,
                nextBillingDate: String(r.next_billing_date),
                billingDay: r.billing_day ? Number(r.billing_day) : undefined,
                billingCycle: r.billing_cycle,
              }) as Subscription
          );
          recurringSubset = recRes.rows.map(
            (r) =>
              ({
                id: String(r.id),
                title: String(r.title ?? ''),
                type: r.type,
                category: String(r.category ?? ''),
                accountId: String(r.account_id ?? ''),
                targetAccountId: r.target_account_id
                  ? String(r.target_account_id)
                  : undefined,
                cardId: r.card_id ? String(r.card_id) : undefined,
                date: String(r.date),
                isRecurring: Boolean(r.is_recurring),
                installmentTotal: r.installment_total
                  ? Number(r.installment_total)
                  : undefined,
                recurrenceSourceId: r.recurrence_source_id
                  ? String(r.recurrence_source_id)
                  : undefined,
                recurrenceOccurrenceDate: r.recurrence_occurrence_date
                  ? String(r.recurrence_occurrence_date)
                  : undefined,
              }) as Transaction
          );
        } else if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          const admin = this.supabaseAdmin;
          const probeTable = async (table: string): Promise<string> => {
            const { data, error, count } = await admin
              .from(table)
              .select('updated_at', { count: 'exact' })
              .eq('user_id', userId)
              .order('updated_at', { ascending: false })
              .limit(1);
            if (error) {
              // Categorias podem não existir (migração 002 pendente),
              // como no carregamento completo.
              if (
                (table === 'lumen_categories' ||
                  table === 'lumen_goal_contributions') &&
                (error.code === 'PGRST205' || error.code === '42P01')
              ) {
                return `${table}=missing`;
              }
              throw error;
            }
            const max = (data?.[0] as { updated_at?: string } | undefined)
              ?.updated_at;
            return `${table}=${count ?? 0}:${max ?? '-'}`;
          };
          // Pagina a sonda: PostgREST corta em 1.000 linhas e uma
          // assinatura/recorrente vencida além do corte faria a
          // sonda responder "nada a gerar" (304 errado, ocorrência
          // nunca nasce enquanto nada mais muda).
          const probeAll = async (
            table: string,
            columns: string,
            extraOr?: string
          ): Promise<Array<Record<string, unknown>>> => {
            const rows: Array<Record<string, unknown>> = [];
            for (let from = 0; ; from += 1000) {
              let query = admin.from(table).select(columns).eq('user_id', userId);
              if (extraOr) query = query.or(extraOr);
              const { data, error } = await query
                .order('id', { ascending: true })
                .range(from, from + 999);
              throwIfRestError(error, `Erro na sonda de ${table}`);
              const page = (data ?? []) as unknown as Array<
                Record<string, unknown>
              >;
              rows.push(...page);
              if (page.length < 1000) break;
            }
            return rows;
          };
          const [tableParts, subRows, recRows] = await Promise.all([
            Promise.all(tables.map(probeTable)),
            probeAll(
              'lumen_subscriptions',
              'id, status, next_billing_date, billing_day, billing_cycle'
            ),
            probeAll(
              'lumen_transactions',
              'id, title, type, category, account_id, target_account_id, card_id, date, is_recurring, installment_total, recurrence_source_id, recurrence_occurrence_date',
              'is_recurring.eq.true,recurrence_source_id.not.is.null'
            ),
          ]);
          parts = tableParts;
          subscriptions = subRows.map(
            (r) =>
              ({
                id: String(r.id),
                status: r.status,
                nextBillingDate: String(r.next_billing_date),
                billingDay: r.billing_day ? Number(r.billing_day) : undefined,
                billingCycle: r.billing_cycle,
              }) as Subscription
          );
          recurringSubset = recRows.map(
            (r) =>
              ({
                id: String(r.id),
                title: String(r.title ?? ''),
                type: r.type,
                category: String(r.category ?? ''),
                accountId: String(r.account_id ?? ''),
                targetAccountId: r.target_account_id
                  ? String(r.target_account_id)
                  : undefined,
                cardId: r.card_id ? String(r.card_id) : undefined,
                date: String(r.date),
                isRecurring: Boolean(r.is_recurring),
                installmentTotal: r.installment_total
                  ? Number(r.installment_total)
                  : undefined,
                recurrenceSourceId: r.recurrence_source_id
                  ? String(r.recurrence_source_id)
                  : undefined,
                recurrenceOccurrenceDate: r.recurrence_occurrence_date
                  ? String(r.recurrence_occurrence_date)
                  : undefined,
              }) as Transaction
          );
        } else {
          // Local: hash do armazenamento cru (inclui soft-deleted).
          const raw = this.getLocalData(userId);
          parts = [
            crypto
              .createHash('sha256')
              .update(JSON.stringify(raw))
              .digest('hex'),
          ];
          subscriptions = raw.subscriptions;
          recurringSubset = raw.transactions;
        }

        const cycleBySource = new Map(
          subscriptions.map((s) => [s.id, s.billingCycle])
        );
        const existing = collectExistingOccurrences(
          recurringSubset,
          cycleBySource
        );
        const generationDue =
          subscriptions.some((sub) => {
            const plan = planSubscriptionOccurrences(sub, today, existing);
            return (
              plan.occurrenceDates.length > 0 ||
              plan.nextBillingDate !== sub.nextBillingDate
            );
          }) ||
          selectRecurringRoots(recurringSubset).some(
            (root) =>
              planRecurringTransactionOccurrences(
                root,
                today,
                existingOccurrencesForRoot(root, recurringSubset, existing)
              ).occurrenceDates.length > 0
          );

        const version = crypto
          .createHash('sha256')
          .update(`${userId}|${parts.join('|')}`)
          .digest('hex')
          .slice(0, 32);
        return { version, generationDue };
      } catch {
        // Sonda é otimização: falhou, carrega tudo (nunca 304 errado).
        return null;
      }
    }

    private async loadUserDataRaw(
      userId: string
    ): Promise<UserFinancialData> {
      await this.purgeExpiredDeletedTransactions(userId);
      if (this.isPostgresActive() && this.pool) {
        const queryWithFallback = async (sql: string, legacySql: string) => {
          try {
            return await this.pool!.query(sql, [userId]);
          } catch (err) {
            if (!isMissingColumnError(err) && (err as { code?: string })?.code !== '42P01') throw err;
            return legacySql
              ? this.pool!.query(legacySql, [userId])
              : { rows: [] as Array<Record<string, unknown>> };
          }
        };
        const [accRes, cardRes, txRes, subRes, budRes, goalRes, contribRes, catRes] = await Promise.all([
          // Soft delete (015): excluídas somem; fallback pré-migração.
          queryWithFallback(
            `SELECT id, name, institution, kind, initial_balance_cents, yield_label
             FROM public.lumen_accounts WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at ASC`,
            `SELECT id, name, institution, kind, initial_balance_cents, yield_label
             FROM public.lumen_accounts WHERE user_id = $1 ORDER BY created_at ASC`
          ),
          queryWithFallback(
            `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network
             FROM public.lumen_credit_cards WHERE user_id = $1 AND deleted_at IS NULL ORDER BY created_at ASC`,
            `SELECT id, name, issuer, last_four, limit_cents, closing_day, due_day, network
             FROM public.lumen_credit_cards WHERE user_id = $1 ORDER BY created_at ASC`
          ),
          queryWithFallback(
            `SELECT ${TRANSACTION_COLUMNS}
             FROM public.lumen_transactions
             WHERE user_id = $1 AND deleted_at IS NULL
             ORDER BY date DESC, created_at DESC`,
            `SELECT ${TRANSACTION_COLUMNS_NO_RECONCILED}
             FROM public.lumen_transactions
             WHERE user_id = $1 AND deleted_at IS NULL
             ORDER BY date DESC, created_at DESC`
          ),
          this.pool.query(
            `SELECT id, name, category, amount_cents, billing_cycle, next_billing_date, billing_day, card_id, account_id, status
             FROM public.lumen_subscriptions WHERE user_id = $1 ORDER BY created_at ASC`,
            [userId]
          ),
          queryWithFallback(
            `SELECT id, category, limit_cents, month, rollover, kind
             FROM public.lumen_budgets WHERE user_id = $1 ORDER BY created_at ASC`,
            `SELECT id, category, limit_cents
             FROM public.lumen_budgets WHERE user_id = $1 ORDER BY created_at ASC`
          ),
          queryWithFallback(
            `SELECT id, title, target_cents, current_cents, monthly_target_cents, target_date, linked_account_id, linked_baseline_cents
             FROM public.lumen_goals WHERE user_id = $1 ORDER BY created_at ASC`,
            `SELECT id, title, target_cents, current_cents, monthly_target_cents, target_date
             FROM public.lumen_goals WHERE user_id = $1 ORDER BY created_at ASC`
          ),
          queryWithFallback(
            `SELECT id, goal_id, amount_cents, date, account_id, transaction_id, record_only, reversed_at
             FROM public.lumen_goal_contributions WHERE user_id = $1 ORDER BY date DESC, created_at DESC`,
            ''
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
          budgets: budRes.rows.map(mapRowToBudget),
          goals: goalRes.rows.map(mapRowToGoal),
          goalContributions: contribRes.rows.map(mapRowToGoalContribution),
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
              // Migração 015 pendente: sem reconciliação/ajuste.
              return await fetchAll(
                'lumen_transactions',
                TRANSACTION_COLUMNS_NO_RECONCILED,
                'date',
                false,
                true
              );
            } catch (err015) {
              if (!isMissingColumnError(err015)) throw err015;
            }
            try {
              // Migração 013 pendente: sem a coluna da divisão.
              return await fetchAll(
                'lumen_transactions',
                TRANSACTION_COLUMNS_NO_SPLIT,
                'date',
                false,
                true
              );
            } catch (err2) {
              if (!isMissingColumnError(err2)) throw err2;
              try {
                // Migração 012 pendente: sem as colunas de recorrência.
                return await fetchAll(
                  'lumen_transactions',
                  TRANSACTION_COLUMNS_NO_RECURRENCE,
                  'date',
                  false,
                  true
                );
              } catch (err3) {
                if (!isMissingColumnError(err3)) throw err3;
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

        const fetchWithFallback = async (
          table: string,
          columns: string,
          legacyColumns: string
        ): Promise<Array<Record<string, unknown>>> => {
          try {
            return await fetchAll(table, columns, 'created_at', true);
          } catch (err) {
            if (
              err instanceof DbHttpError &&
              (err.code === 'PGRST205' || err.code === '42P01') &&
              !legacyColumns
            ) {
              return [];
            }
            if (!isMissingColumnError(err) || !legacyColumns) throw err;
            return fetchAll(table, legacyColumns, 'created_at', true);
          }
        };
        const [accRows, cardRows, txRows, subRows, budRows, goalRows, contribRows, catRows] =
          await Promise.all([
            // Soft delete (015): só visíveis; pré-migração a coluna
            // não existe e o filtro falha — lista sem filtro então
            // (nenhuma excluída pode existir ainda).
            fetchAll(
              'lumen_accounts',
              'id, name, institution, kind, initial_balance_cents, yield_label',
              'created_at',
              true,
              true
            ).catch((err) => {
              if (!isMissingColumnError(err)) throw err;
              return fetchAll(
                'lumen_accounts',
                'id, name, institution, kind, initial_balance_cents, yield_label',
                'created_at',
                true
              );
            }),
            fetchAll(
              'lumen_credit_cards',
              'id, name, issuer, last_four, limit_cents, closing_day, due_day, network',
              'created_at',
              true,
              true
            ).catch((err) => {
              if (!isMissingColumnError(err)) throw err;
              return fetchAll(
                'lumen_credit_cards',
                'id, name, issuer, last_four, limit_cents, closing_day, due_day, network',
                'created_at',
                true
              );
            }),
            fetchTransactions(),
            fetchSubscriptions(),
            fetchWithFallback(
              'lumen_budgets',
              'id, category, limit_cents, month, rollover, kind',
              'id, category, limit_cents'
            ),
            fetchWithFallback(
              'lumen_goals',
              'id, title, target_cents, current_cents, monthly_target_cents, target_date, linked_account_id, linked_baseline_cents',
              'id, title, target_cents, current_cents, monthly_target_cents, target_date'
            ),
            fetchWithFallback(
              'lumen_goal_contributions',
              'id, goal_id, amount_cents, date, account_id, transaction_id, record_only, reversed_at',
              ''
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
          budgets: budRows.map(mapRowToBudget),
          goals: goalRows.map(mapRowToGoal),
          goalContributions: contribRows.map(mapRowToGoalContribution),
          categories: catRows.map(mapRowToCategory),
        };
      }

      // Local: devolve cópia sem os soft-deleted (o armazenamento cru,
      // com deletedAt, fica em getLocalData para as mutações internas).
      const raw = this.getLocalData(userId);
      return {
        ...raw,
        accounts: raw.accounts.filter((a) => !a.deletedAt),
        cards: raw.cards.filter((c) => !c.deletedAt),
        transactions: visibleTransactions(raw.transactions),
      };
    }
    // "Limpar meus dados" apaga tudo de verdade, inclusive soft-deleted
    // (DELETE sem filtro de deleted_at nos três modos) e o backup de
    // orçamentos duplicados da migração 014 — limpar não pode deixar
    // cópia financeira para trás.
    async clearUserData(userId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(`DELETE FROM public.lumen_transactions WHERE user_id = $1`, [userId]);
          await client.query(`DELETE FROM public.lumen_subscriptions WHERE user_id = $1`, [userId]);
          // Tabelas opcionais (014): existência conferida antes,
          // porque DELETE em tabela ausente aborta a transação.
          for (const table of [
            'lumen_goal_contributions',
            'lumen_budgets_duplicates_backup',
          ]) {
            const exists = await client.query(
              `SELECT to_regclass($1) AS reg`,
              [`public.${table}`]
            );
            if (exists.rows[0]?.reg) {
              await client.query(
                `DELETE FROM public.${table} WHERE user_id = $1`,
                [userId]
              );
            }
          }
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
          'lumen_goal_contributions',
          'lumen_budgets_duplicates_backup',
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
          if (
            (table === 'lumen_goal_contributions' ||
              table === 'lumen_budgets_duplicates_backup') &&
            error &&
            (error.code === 'PGRST205' || error.code === '42P01')
          ) {
            continue;
          }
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
