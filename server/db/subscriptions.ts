import type { Subscription } from '../../src/types/lumen.ts';
import { DbHttpError, isMissingColumnError, throwIfRestError } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { withRecurringOccurrences } from './recurringOccurrences.ts';

/** Dia âncora efetivo: o informado, ou o dia da próxima cobrança. */
export function effectiveBillingDay(sub: Subscription): number {
  if (sub.billingDay && sub.billingDay >= 1 && sub.billingDay <= 31) {
    return sub.billingDay;
  }
  return Number(sub.nextBillingDate.slice(8, 10)) || 1;
}

/** Repositório de assinaturas (+ geração de ocorrências). */
export function withSubscriptions<TBase extends DbConstructor>(Base: TBase) {
  return withRecurringOccurrences(class extends Base {
    /* ---------------- SUBSCRIPTIONS ---------------- */
    async upsertSubscription(
      userId: string,
      sub: Subscription,
      isEdit: boolean
    ): Promise<Subscription> {
      if (this.isPostgresActive() && this.pool) {
        if (isEdit) {
          const res = await this.pool.query(
            `UPDATE public.lumen_subscriptions
             SET name = $1, category = $2, amount_cents = $3, billing_cycle = $4,
                 next_billing_date = $5, card_id = $6, account_id = $7, status = $8,
                 billing_day = CASE
                   WHEN next_billing_date = $5 AND billing_day IS NOT NULL
                     AND $11::int IS NULL THEN billing_day
                   ELSE COALESCE($11, substring($5 FROM 9 FOR 2)::INTEGER)
                 END,
                 updated_at = NOW()
             WHERE id = $9 AND user_id = $10
             RETURNING billing_day`,
            [
              sub.name,
              sub.category,
              sub.amountCents,
              sub.billingCycle,
              sub.nextBillingDate,
              sub.cardId ?? null,
              sub.accountId ?? null,
              sub.status,
              sub.id,
              userId,
              sub.billingDay ?? null,
            ]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Assinatura não encontrada.');
          }
          const savedDay = Number(res.rows[0]?.billing_day);
          if (savedDay >= 1 && savedDay <= 31) sub = { ...sub, billingDay: savedDay };
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_subscriptions
             (id, user_id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status, billing_day, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())`,
            [
              sub.id,
              userId,
              sub.name,
              sub.category,
              sub.amountCents,
              sub.billingCycle,
              sub.nextBillingDate,
              sub.cardId ?? null,
              sub.accountId ?? null,
              sub.status,
              effectiveBillingDay(sub),
            ]
          );
          sub = { ...sub, billingDay: effectiveBillingDay(sub) };
        }
        return sub;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        // Editar sem mudar a data preserva a âncora gravada (31 não
        // vira 28 só porque fevereiro clampou a próxima cobrança).
        let billingDay = effectiveBillingDay(sub);
        if (isEdit && !sub.billingDay) {
          const existing = await admin
            .from('lumen_subscriptions')
            .select('next_billing_date, billing_day')
            .eq('id', sub.id)
            .eq('user_id', userId)
            .limit(1);
          const row = existing.data?.[0] as
            | { next_billing_date?: string; billing_day?: number | null }
            | undefined;
          if (
            !existing.error &&
            row &&
            String(row.next_billing_date) === sub.nextBillingDate &&
            row.billing_day &&
            row.billing_day >= 1 &&
            row.billing_day <= 31
          ) {
            billingDay = row.billing_day;
          }
        }
        const payload: Record<string, unknown> = {
          id: sub.id,
          user_id: userId,
          name: sub.name,
          category: sub.category,
          amount_cents: sub.amountCents,
          billing_cycle: sub.billingCycle,
          next_billing_date: sub.nextBillingDate,
          card_id: sub.cardId ?? null,
          account_id: sub.accountId ?? null,
          status: sub.status,
          billing_day: billingDay,
          updated_at: new Date().toISOString(),
        };
        const attempt = (body: Record<string, unknown>) =>
          isEdit
            ? admin
                .from('lumen_subscriptions')
                .update(body)
                .eq('id', sub.id)
                .eq('user_id', userId)
                .select('id')
            : admin.from('lumen_subscriptions').insert(body).select('id');
        let { data, error } = await attempt(payload);
        if (error && isMissingColumnError(error)) {
          // Migração 012 pendente: grava sem a âncora.
          const legacy = { ...payload };
          delete legacy.billing_day;
          ({ data, error } = await attempt(legacy));
        }
        throwIfRestError(
          error,
          isEdit ? 'Erro ao atualizar assinatura' : 'Erro ao criar assinatura'
        );
        if (isEdit && (!data || data.length === 0)) {
          throw new DbHttpError(404, 'Assinatura não encontrada.');
        }
        return { ...sub, billingDay };
      }

      const data = this.getLocalData(userId);
      const existing = data.subscriptions.find((s) => s.id === sub.id);
      if (isEdit && !existing) {
        throw new DbHttpError(404, 'Assinatura não encontrada.');
      }
      const saved: Subscription = {
        ...sub,
        billingDay:
          isEdit &&
          existing &&
          !sub.billingDay &&
          existing.nextBillingDate === sub.nextBillingDate &&
          existing.billingDay
            ? existing.billingDay
            : effectiveBillingDay(sub),
      };
      if (isEdit) {
        data.subscriptions = data.subscriptions.map((s) =>
          s.id === sub.id ? saved : s
        );
      } else {
        data.subscriptions.push(saved);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return saved;
    }

    async toggleSubscriptionStatus(userId: string, subId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_subscriptions
           SET status = CASE WHEN status = 'active' THEN 'canceled' ELSE 'active' END, updated_at = NOW()
           WHERE id = $1 AND user_id = $2`,
          [subId, userId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Assinatura não encontrada.');
        }
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .select('status')
          .eq('id', subId)
          .eq('user_id', userId)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar assinatura');
        const [row] = data ?? [];
        if (!row) {
          throw new DbHttpError(404, 'Assinatura não encontrada.');
        }
        const nextStatus = row.status === 'active' ? 'canceled' : 'active';
        const updateRes = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .update({ status: nextStatus, updated_at: new Date().toISOString() })
          .eq('id', subId)
          .eq('user_id', userId)
          .eq('status', row.status)
          .select('id');
        throwIfRestError(updateRes.error, 'Erro ao alternar status da assinatura');
        return;
      }

      const data = this.getLocalData(userId);
      if (!data.subscriptions.some((s) => s.id === subId)) {
        throw new DbHttpError(404, 'Assinatura não encontrada.');
      }
      data.subscriptions = data.subscriptions.map((s) =>
        s.id === subId
          ? { ...s, status: s.status === 'active' ? 'canceled' : 'active' }
          : s
      );
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
    }

    async deleteSubscription(userId: string, subId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool.query(
          `DELETE FROM public.lumen_subscriptions WHERE id = $1 AND user_id = $2`,
          [subId, userId]
        );
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .delete()
          .eq('id', subId)
          .eq('user_id', userId);
        throwIfRestError(error, 'Erro ao excluir assinatura');
        return;
      }

      const data = this.getLocalData(userId);
      data.subscriptions = data.subscriptions.filter((s) => s.id !== subId);
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls.from('lumen_subscriptions').delete().eq('id', subId).eq('user_id', userId);
      }
    }
  });
}
