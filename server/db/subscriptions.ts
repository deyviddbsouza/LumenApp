import type { Subscription } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de assinaturas. */
export function withSubscriptions<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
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
                 next_billing_date = $5, card_id = $6, account_id = $7, status = $8, updated_at = NOW()
             WHERE id = $9 AND user_id = $10`,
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
            ]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Assinatura não encontrada.');
          }
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_subscriptions
             (id, user_id, name, category, amount_cents, billing_cycle, next_billing_date, card_id, account_id, status, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())`,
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
            ]
          );
        }
        return sub;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = {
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
          updated_at: new Date().toISOString(),
        };
        if (isEdit) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_subscriptions')
            .update(payload)
            .eq('id', sub.id)
            .eq('user_id', userId)
            .select('id');
          throwIfRestError(error, 'Erro ao atualizar assinatura');
          if (!data || data.length === 0) {
            throw new DbHttpError(404, 'Assinatura não encontrada.');
          }
        } else {
          const { error } = await this.supabaseAdmin
            .from('lumen_subscriptions')
            .insert(payload);
          throwIfRestError(error, 'Erro ao criar assinatura');
        }
        return sub;
      }

      const data = this.getLocalData(userId);
      if (isEdit) {
        if (!data.subscriptions.some((s) => s.id === sub.id)) {
          throw new DbHttpError(404, 'Assinatura não encontrada.');
        }
        data.subscriptions = data.subscriptions.map((s) => (s.id === sub.id ? sub : s));
      } else {
        data.subscriptions.push(sub);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return sub;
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
  };
}
