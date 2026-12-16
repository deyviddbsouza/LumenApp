import type { Budget } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de orçamentos (planejamento). */
export function withBudgets<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- BUDGETS ---------------- */
    async upsertBudget(
      userId: string,
      budget: Budget,
      isEdit: boolean
    ): Promise<Budget> {
      if (this.isPostgresActive() && this.pool) {
        if (isEdit) {
          const res = await this.pool.query(
            `UPDATE public.lumen_budgets SET category = $1, limit_cents = $2, updated_at = NOW() WHERE id = $3 AND user_id = $4`,
            [budget.category, budget.limitCents, budget.id, userId]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Planejamento não encontrado.');
          }
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_budgets (id, user_id, category, limit_cents, updated_at) VALUES ($1, $2, $3, $4, NOW())`,
            [budget.id, userId, budget.category, budget.limitCents]
          );
        }
        return budget;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = {
          id: budget.id,
          user_id: userId,
          category: budget.category,
          limit_cents: budget.limitCents,
          updated_at: new Date().toISOString(),
        };
        if (isEdit) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_budgets')
            .update(payload)
            .eq('id', budget.id)
            .eq('user_id', userId)
            .select('id');
          throwIfRestError(error, 'Erro ao atualizar planejamento');
          if (!data || data.length === 0) {
            throw new DbHttpError(404, 'Planejamento não encontrado.');
          }
        } else {
          const { error } = await this.supabaseAdmin
            .from('lumen_budgets')
            .insert(payload);
          throwIfRestError(error, 'Erro ao criar planejamento');
        }
        return budget;
      }

      const data = this.getLocalData(userId);
      if (isEdit) {
        if (!data.budgets.some((b) => b.id === budget.id)) {
          throw new DbHttpError(404, 'Planejamento não encontrado.');
        }
        data.budgets = data.budgets.map((b) => (b.id === budget.id ? budget : b));
      } else {
        data.budgets.push(budget);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return budget;
    }

    async deleteBudget(userId: string, budgetId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool.query(
          `DELETE FROM public.lumen_budgets WHERE id = $1 AND user_id = $2`,
          [budgetId, userId]
        );
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_budgets')
          .delete()
          .eq('id', budgetId)
          .eq('user_id', userId);
        throwIfRestError(error, 'Erro ao excluir planejamento');
        return;
      }

      const data = this.getLocalData(userId);
      data.budgets = data.budgets.filter((b) => b.id !== budgetId);
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls.from('lumen_budgets').delete().eq('id', budgetId).eq('user_id', userId);
      }
    }
  };
}
