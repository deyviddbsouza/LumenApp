import crypto from 'crypto';
import type { Subscription, Transaction } from '../../src/types/lumen.ts';
import {
  buildRecurringTransaction,
  buildSubscriptionTransaction,
  collectExistingOccurrences,
  existingOccurrencesForRoot,
  recurringSeriesKey,
  selectRecurringRoots,
  occurrenceKey,
  occurrencePeriodKey,
  planRecurringTransactionOccurrences,
  planSubscriptionOccurrences,
  type ExistingOccurrences,
} from '../../src/utils/recurringOccurrences.ts';
import {
  isMissingColumnError,
  throwIfRestError,
  type UserFinancialData,
} from './shared.ts';
import type { DbConstructor } from './base.ts';

export interface GeneratedOccurrencesResult {
  /** Lançamentos efetivamente criados nesta geração. */
  count: number;
  /** Compatibilidade: backlog não capa mais, ele pula. */
  capped: boolean;
  /** Ocorrências antigas puladas (não geradas retroativamente). */
  skippedBacklog: number;
  /** Houve plano de geração/avanço (vale recarregar os dados). */
  attempted: boolean;
}

/**
 * Id determinístico da ocorrência: a mesma assinatura+data gera o
 * mesmo id em qualquer aparelho/sessão, então a PK também segura a
 * idempotência mesmo antes da migração 012.
 */
export function occurrenceTransactionId(
  sourceId: string,
  occurrenceDate: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${sourceId}|${occurrenceDate}`)
    .digest('hex')
    .slice(0, 24);
  return `tx_rec_${hash}`;
}

/** Hoje no fuso do servidor (mesma convenção do pagamento de fatura). */
export function serverTodayISO(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Geração oportunista de ocorrências (assinaturas + recorrentes
 * mensais), chamada no carregamento de dados — sem cron/job: quem
 * não abre o app não acumula processo, e ao abrir as ocorrências
 * vencidas aparecem como pendentes com a data certa.
 */
export function withRecurringOccurrences<TBase extends DbConstructor>(
  Base: TBase
) {
  return class extends Base {
    /**
     * Chaves de ocorrência já existentes entre os soft-deleted
     * (excluir o gerado não regenera). Só consulta quando há algo
     * vencido para gerar; sem as colunas da migração 012, cai para
     * os ids determinísticos soft-deleted.
     */
    private async deletedOccurrenceKeys(
      userId: string,
      cycleBySource: Map<string, Subscription['billingCycle']>
    ): Promise<ExistingOccurrences> {
      const existing: ExistingOccurrences = {
        keys: new Set(),
        periods: new Set(),
      };
      const addRow = (r: Record<string, unknown>) => {
        const sourceId = r.recurrence_source_id
          ? String(r.recurrence_source_id)
          : null;
        const date = r.recurrence_occurrence_date
          ? String(r.recurrence_occurrence_date)
          : null;
        if (sourceId && date) {
          existing.keys.add(occurrenceKey(sourceId, date));
          existing.periods.add(
            occurrencePeriodKey(
              sourceId,
              cycleBySource.get(sourceId) ?? 'monthly',
              date
            )
          );
        }
        // Id determinístico soft-deleted também bloqueia (pré-012 o
        // vínculo não persiste, mas o id sim).
        if (r.id) existing.keys.add(`id|${String(r.id)}`);
      };

      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `SELECT id, recurrence_source_id, recurrence_occurrence_date
           FROM public.lumen_transactions
           WHERE user_id = $1 AND deleted_at IS NOT NULL
             AND (recurrence_source_id IS NOT NULL OR id LIKE 'tx_rec_%')`,
          [userId]
        );
        for (const row of res.rows) addRow(row);
        return existing;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const fetchDeleted = async (columns: string) => {
          const rows: Array<Record<string, unknown>> = [];
          for (let from = 0; ; from += 1000) {
            const { data, error } = await admin
              .from('lumen_transactions')
              .select(columns)
              .eq('user_id', userId)
              .not('deleted_at', 'is', null)
              .order('id', { ascending: true })
              .range(from, from + 999);
            if (error) throw error;
            const page = (data ?? []) as unknown as Array<
              Record<string, unknown>
            >;
            rows.push(...page);
            if (page.length < 1000) break;
          }
          return rows;
        };
        try {
          for (const row of await fetchDeleted(
            'id, recurrence_source_id, recurrence_occurrence_date'
          )) {
            addRow(row);
          }
        } catch (err) {
          if (!isMissingColumnError(err)) {
            throwIfRestError(
              err as { message?: string; code?: string },
              'Erro ao verificar ocorrências geradas'
            );
          }
          // Migração 012 pendente: só os ids determinísticos.
          for (const row of await fetchDeleted('id')) addRow(row);
        }
        return existing;
      }

      const raw = this.getLocalData(userId);
      for (const tx of raw.transactions) {
        if (!tx.deletedAt) continue;
        addRow({
          id: tx.id,
          recurrence_source_id: tx.recurrenceSourceId ?? null,
          recurrence_occurrence_date: tx.recurrenceOccurrenceDate ?? null,
        });
      }
      return existing;
    }

    /**
     * Avança a próxima cobrança só se ela ainda for a esperada e a
     * assinatura seguir ativa: dois aparelhos gerando ao mesmo tempo
     * avançam uma vez só, para a mesma data.
     */
    private async advanceSubscriptionBilling(
      userId: string,
      sub: Subscription,
      nextBillingDate: string,
      billingDay: number
    ): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool.query(
          `UPDATE public.lumen_subscriptions
           SET next_billing_date = $1, billing_day = COALESCE(billing_day, $2),
               updated_at = NOW()
           WHERE id = $3 AND user_id = $4
             AND next_billing_date = $5 AND status = 'active'`,
          [nextBillingDate, billingDay, sub.id, userId, sub.nextBillingDate]
        );
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const attempt = (body: Record<string, unknown>) =>
          admin
            .from('lumen_subscriptions')
            .update(body)
            .eq('id', sub.id)
            .eq('user_id', userId)
            .eq('next_billing_date', sub.nextBillingDate)
            .eq('status', 'active')
            .select('id');
        const body: Record<string, unknown> = {
          next_billing_date: nextBillingDate,
          updated_at: new Date().toISOString(),
        };
        if (!sub.billingDay) body.billing_day = billingDay;
        let { error } = await attempt(body);
        if (error && isMissingColumnError(error)) {
          delete body.billing_day;
          ({ error } = await attempt(body));
        }
        throwIfRestError(error, 'Erro ao avançar a próxima cobrança');
        return;
      }

      const data = this.getLocalData(userId);
      const current = data.subscriptions.find((s) => s.id === sub.id);
      if (
        current &&
        current.status === 'active' &&
        current.nextBillingDate === sub.nextBillingDate
      ) {
        current.nextBillingDate = nextBillingDate;
        if (!current.billingDay) current.billingDay = billingDay;
        this.saveLocal();
      }
    }

    /**
     * Gera as ocorrências vencidas a partir dos dados já carregados.
     * Idempotente: chave fonte+ocorrência única no banco, id
     * determinístico e avanço condicional da cobrança.
     */
    async generateDueOccurrences(
      userId: string,
      data: UserFinancialData,
      todayISO: string = serverTodayISO()
    ): Promise<GeneratedOccurrencesResult> {
      const cycleBySource = new Map<string, Subscription['billingCycle']>(
        data.subscriptions.map((s) => [s.id, s.billingCycle])
      );
      const visibleExisting = collectExistingOccurrences(
        data.transactions,
        cycleBySource
      );
      for (const tx of data.transactions) {
        visibleExisting.keys.add(`id|${tx.id}`);
      }

      // Assinatura vinculada a conta/cartão excluído (soft delete):
      // geração pausa sem avançar a cobrança — nada de lançamento
      // órfão; ao restaurar, gera o que venceu (backlog contido).
      const visibleAccountIds = new Set(data.accounts.map((a) => a.id));
      const visibleCardIds = new Set(data.cards.map((c) => c.id));
      const subPlans = data.subscriptions
        .filter(
          (s) =>
            s.status === 'active' &&
            (!s.accountId || visibleAccountIds.has(s.accountId)) &&
            (!s.cardId || visibleCardIds.has(s.cardId))
        )
        .map((sub) => ({
          sub,
          plan: planSubscriptionOccurrences(sub, todayISO, visibleExisting),
        }))
        .filter(
          ({ sub, plan }) =>
            plan.occurrenceDates.length > 0 ||
            plan.nextBillingDate !== sub.nextBillingDate
        );
      // Uma raiz geradora por série (a mais recente): raízes
      // manuais de meses anteriores são histórico, não fontes
      // paralelas — cada uma gerando duplicava a série inteira.
      const roots = selectRecurringRoots(data.transactions);
      const rootPlans = roots
        .map((root) => ({
          root,
          plan: planRecurringTransactionOccurrences(
            root,
            todayISO,
            existingOccurrencesForRoot(root, data.transactions, visibleExisting)
          ),
        }))
        .filter(
          ({ plan }) =>
            plan.occurrenceDates.length > 0 || plan.skippedBacklog > 0
        );

      if (subPlans.length === 0 && rootPlans.length === 0) {
        return { count: 0, capped: false, skippedBacklog: 0, attempted: false };
      }

      // Há algo vencido: ocorrências soft-deleted também contam como
      // existentes (excluir o gerado não regenera).
      const deleted = await this.deletedOccurrenceKeys(userId, cycleBySource);
      const isDeleted = (sourceId: string, date: string) =>
        deleted.keys.has(occurrenceKey(sourceId, date)) ||
        deleted.keys.has(`id|${occurrenceTransactionId(sourceId, date)}`) ||
        deleted.periods.has(
          occurrencePeriodKey(
            sourceId,
            cycleBySource.get(sourceId) ?? 'monthly',
            date
          )
        );

      const toCreate: Transaction[] = [];
      let capped = false;
      let skippedBacklog = 0;
      for (const { sub, plan } of subPlans) {
        capped = capped || plan.capped;
        skippedBacklog += plan.skippedBacklog;
        for (const date of plan.occurrenceDates) {
          if (isDeleted(sub.id, date)) continue;
          toCreate.push(
            buildSubscriptionTransaction(
              sub,
              date,
              occurrenceTransactionId(sub.id, date)
            )
          );
        }
      }
      // Raízes por série pré-computadas uma vez (antes era uma
      // varredura completa das transações por raiz geradora).
      const rootIdsBySeries = new Map<string, string[]>();
      for (const tx of data.transactions) {
        if (!tx.isRecurring || tx.recurrenceSourceId) continue;
        const key = recurringSeriesKey(tx);
        const list = rootIdsBySeries.get(key) ?? [];
        list.push(tx.id);
        rootIdsBySeries.set(key, list);
      }
      for (const { root, plan } of rootPlans) {
        capped = capped || plan.capped;
        skippedBacklog += plan.skippedBacklog;
        // Excluída gerada por qualquer raiz da série também bloqueia.
        const seriesRootIds =
          rootIdsBySeries.get(recurringSeriesKey(root)) ?? [root.id];
        for (const date of plan.occurrenceDates) {
          if (seriesRootIds.some((id) => isDeleted(id, date))) continue;
          toCreate.push(
            buildRecurringTransaction(
              root,
              date,
              occurrenceTransactionId(root.id, date)
            )
          );
        }
      }

      let createdCount = 0;
      if (toCreate.length > 0) {
        const { created } = await this.insertTransactionsBulk(
          userId,
          toCreate
        );
        createdCount = created.length;
      }

      // Avança mesmo se tudo já existia (ex.: outro aparelho gerou e
      // caiu antes de avançar): o avanço condicional é idempotente.
      for (const { sub, plan } of subPlans) {
        if (plan.nextBillingDate !== sub.nextBillingDate) {
          await this.advanceSubscriptionBilling(
            userId,
            sub,
            plan.nextBillingDate,
            plan.billingDay
          );
        }
      }

      return { count: createdCount, capped, skippedBacklog, attempted: true };
    }
  };
}
