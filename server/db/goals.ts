import type { Goal } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError } from './shared.ts';
import { applyGoalContribution } from '../../src/utils/planningInsights.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de metas e aportes. */
export function withGoals<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- GOALS ---------------- */
    async upsertGoal(userId: string, goal: Goal, isEdit: boolean): Promise<Goal> {
      if (this.isPostgresActive() && this.pool) {
        if (isEdit) {
          const res = await this.pool.query(
            `UPDATE public.lumen_goals
             SET title = $1, target_cents = $2, current_cents = $3, monthly_target_cents = $4, target_date = $5, updated_at = NOW()
             WHERE id = $6 AND user_id = $7`,
            [
              goal.title,
              goal.targetCents,
              goal.currentCents,
              goal.monthlyTargetCents,
              goal.targetDate,
              goal.id,
              userId,
            ]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Meta não encontrada.');
          }
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_goals (id, user_id, title, target_cents, current_cents, monthly_target_cents, target_date, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [
              goal.id,
              userId,
              goal.title,
              goal.targetCents,
              goal.currentCents,
              goal.monthlyTargetCents,
              goal.targetDate,
            ]
          );
        }
        return goal;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = {
          id: goal.id,
          user_id: userId,
          title: goal.title,
          target_cents: goal.targetCents,
          current_cents: goal.currentCents,
          monthly_target_cents: goal.monthlyTargetCents,
          target_date: goal.targetDate,
          updated_at: new Date().toISOString(),
        };
        if (isEdit) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_goals')
            .update(payload)
            .eq('id', goal.id)
            .eq('user_id', userId)
            .select('id');
          throwIfRestError(error, 'Erro ao atualizar meta');
          if (!data || data.length === 0) {
            throw new DbHttpError(404, 'Meta não encontrada.');
          }
        } else {
          const { error } = await this.supabaseAdmin
            .from('lumen_goals')
            .insert(payload);
          throwIfRestError(error, 'Erro ao criar meta');
        }
        return goal;
      }

      const data = this.getLocalData(userId);
      if (isEdit) {
        if (!data.goals.some((g) => g.id === goal.id)) {
          throw new DbHttpError(404, 'Meta não encontrada.');
        }
        data.goals = data.goals.map((g) => (g.id === goal.id ? goal : g));
      } else {
        data.goals.push(goal);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return goal;
    }

    /**
     * Aplica o aporte (ou sua reversão, se negativo) e retorna o delta
     * REALMENTE aplicado: positivo é limitado ao que falta para o alvo
     * e negativo nunca deixa o saldo abaixo de zero. O cliente usa
     * esse delta no "Desfazer", que assim nunca tira mais do que entrou
     * nem deixa a meta abaixo do valor anterior ao aporte.
     */
    async contributeGoal(
      userId: string,
      goalId: string,
      amountCents: number
    ): Promise<number> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `WITH prev AS (
             SELECT current_cents FROM public.lumen_goals
             WHERE id = $2 AND user_id = $3 FOR UPDATE
           ), upd AS (
             UPDATE public.lumen_goals
             SET current_cents = CASE
                   WHEN $1 > 0 THEN LEAST(GREATEST(current_cents, target_cents), current_cents + $1)
                   ELSE GREATEST(0, current_cents + $1)
                 END,
                 updated_at = NOW()
             WHERE id = $2 AND user_id = $3
             RETURNING current_cents
           )
           SELECT prev.current_cents AS prev_cents, upd.current_cents AS next_cents
           FROM prev, upd`,
          [amountCents, goalId, userId]
        );
        if ((res.rowCount ?? 0) === 0) {
          throw new DbHttpError(404, 'Meta não encontrada.');
        }
        return Number(res.rows[0].next_cents) - Number(res.rows[0].prev_cents);
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_goals')
          .select('target_cents, current_cents')
          .eq('id', goalId)
          .eq('user_id', userId)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar meta');
        const [row] = data ?? [];
        if (!row) {
          throw new DbHttpError(404, 'Meta não encontrada.');
        }
        const { nextCurrentCents, appliedCents } = applyGoalContribution(
          {
            currentCents: Number(row.current_cents),
            targetCents: Number(row.target_cents),
          },
          amountCents
        );
        const updateRes = await this.supabaseAdmin
          .from('lumen_goals')
          .update({ current_cents: nextCurrentCents, updated_at: new Date().toISOString() })
          .eq('id', goalId)
          .eq('user_id', userId)
          .select('id');
        throwIfRestError(updateRes.error, 'Erro ao contribuir para a meta');
        return appliedCents;
      }

      const data = this.getLocalData(userId);
      const goal = data.goals.find((g) => g.id === goalId);
      if (!goal) {
        throw new DbHttpError(404, 'Meta não encontrada.');
      }
      const { nextCurrentCents, appliedCents } = applyGoalContribution(
        goal,
        amountCents
      );
      data.goals = data.goals.map((g) =>
        g.id === goalId ? { ...g, currentCents: nextCurrentCents } : g
      );
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return appliedCents;
    }

    async deleteGoal(userId: string, goalId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool.query(
          `DELETE FROM public.lumen_goals WHERE id = $1 AND user_id = $2`,
          [goalId, userId]
        );
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_goals')
          .delete()
          .eq('id', goalId)
          .eq('user_id', userId);
        throwIfRestError(error, 'Erro ao excluir meta');
        return;
      }

      const data = this.getLocalData(userId);
      data.goals = data.goals.filter((g) => g.id !== goalId);
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls.from('lumen_goals').delete().eq('id', goalId).eq('user_id', userId);
      }
    }
  };
}
