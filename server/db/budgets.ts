import type { Budget } from '../../src/types/lumen.ts';
import {
  DbHttpError,
  isMissingColumnError,
  mapRowToBudget,
  throwIfRestError,
} from './shared.ts';
import type { DbConstructor } from './base.ts';

const DUPLICATE_MESSAGE =
  'Já existe um orçamento para esta categoria neste mês. Edite o existente.';

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: unknown }).code === '23505'
  );
}

/** Repositório de orçamentos (planejamento por vigência mensal). */
export function withBudgets<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- BUDGETS ---------------- */
    async upsertBudget(
      userId: string,
      input: Budget,
      isEdit: boolean
    ): Promise<Budget> {
      const budget: Budget = {
        ...input,
        month: input.month ?? new Date().toISOString().slice(0, 7),
      };

      if (this.isPostgresActive() && this.pool) {
        try {
          if (isEdit) {
            // Editar linha de outro mês não move a vigência (isso
            // reavaliaria o passado): vira linha nova do mês pedido.
            const existing = await this.pool.query(
              `SELECT month FROM public.lumen_budgets WHERE id = $1 AND user_id = $2`,
              [budget.id, userId]
            ).catch((err: unknown) => {
              if (isMissingColumnError(err)) return null;
              throw err;
            });
            const existingMonth = existing?.rows[0]?.month
              ? String(existing.rows[0].month)
              : null;
            if (existing && existing.rows.length === 0) {
              throw new DbHttpError(404, 'Planejamento não encontrado.');
            }
            if (!existing || existingMonth === budget.month || !existingMonth) {
              const res = await this.pool.query(
                `UPDATE public.lumen_budgets
                 SET category = $1, limit_cents = $2, month = $3,
                     rollover = $4, kind = $5, updated_at = NOW()
                 WHERE id = $6 AND user_id = $7`,
                [
                  budget.category,
                  budget.limitCents,
                  budget.month,
                  Boolean(budget.rollover),
                  budget.kind ?? 'category',
                  budget.id,
                  userId,
                ]
              ).catch(async (err: unknown) => {
                if (!isMissingColumnError(err)) throw err;
                // Migração 014 pendente: grava o formato antigo.
                return this.pool!.query(
                  `UPDATE public.lumen_budgets SET category = $1, limit_cents = $2, updated_at = NOW() WHERE id = $3 AND user_id = $4`,
                  [budget.category, budget.limitCents, budget.id, userId]
                );
              });
              if ((res.rowCount ?? 0) === 0) {
                throw new DbHttpError(404, 'Planejamento não encontrado.');
              }
              return budget;
            }
            // Mês diferente: cai para inserção de linha nova abaixo.
            budget.id = `bud_${crypto.randomUUID()}`;
          }
          await this.pool.query(
            `INSERT INTO public.lumen_budgets
               (id, user_id, category, limit_cents, month, rollover, kind, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [
              budget.id,
              userId,
              budget.category,
              budget.limitCents,
              budget.month,
              Boolean(budget.rollover),
              budget.kind ?? 'category',
            ]
          ).catch(async (err: unknown) => {
            if (!isMissingColumnError(err)) throw err;
            await this.pool!.query(
              `INSERT INTO public.lumen_budgets (id, user_id, category, limit_cents, updated_at) VALUES ($1, $2, $3, $4, NOW())`,
              [budget.id, userId, budget.category, budget.limitCents]
            );
          });
        } catch (err) {
          if (isUniqueViolation(err)) {
            throw new DbHttpError(409, DUPLICATE_MESSAGE);
          }
          throw err;
        }
        return budget;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        // Pré-checagem: dois dispositivos não criam duplicado; o
        // UNIQUE (migração 014) é a trava final na corrida.
        const { data: dupRows, error: dupError } = await admin
          .from('lumen_budgets')
          .select('id')
          .eq('user_id', userId)
          .eq('category', budget.category)
          .eq('month', budget.month)
          .limit(2);
        if (!dupError && dupRows?.some((r) => String(r.id) !== budget.id)) {
          throw new DbHttpError(409, DUPLICATE_MESSAGE);
        }
        if (isEdit) {
          const { data: existingRows } = await admin
            .from('lumen_budgets')
            .select('id, month')
            .eq('id', budget.id)
            .eq('user_id', userId)
            .limit(1);
          const existing = existingRows?.[0] as
            | Record<string, unknown>
            | undefined;
          if (!existing) {
            throw new DbHttpError(404, 'Planejamento não encontrado.');
          }
          if (existing.month && String(existing.month) !== budget.month) {
            budget.id = `bud_${crypto.randomUUID()}`;
            isEdit = false;
          }
        }
        const payload: Record<string, unknown> = {
          id: budget.id,
          user_id: userId,
          category: budget.category,
          limit_cents: budget.limitCents,
          month: budget.month,
          rollover: Boolean(budget.rollover),
          kind: budget.kind ?? 'category',
          updated_at: new Date().toISOString(),
        };
        const attempt = (body: Record<string, unknown>) =>
          isEdit
            ? admin
                .from('lumen_budgets')
                .update(body)
                .eq('id', budget.id)
                .eq('user_id', userId)
                .select('id')
            : admin.from('lumen_budgets').insert(body).select('id');
        let { data, error } = await attempt(payload);
        if (error && isMissingColumnError(error)) {
          const legacy = { ...payload };
          delete legacy.month;
          delete legacy.rollover;
          delete legacy.kind;
          ({ data, error } = await attempt(legacy));
        }
        if (error?.code === '23505') {
          throw new DbHttpError(409, DUPLICATE_MESSAGE);
        }
        throwIfRestError(
          error,
          isEdit ? 'Erro ao atualizar planejamento' : 'Erro ao criar planejamento'
        );
        if (isEdit && (!data || data.length === 0)) {
          throw new DbHttpError(404, 'Planejamento não encontrado.');
        }
        return budget;
      }

      const data = this.getLocalData(userId);
      data.goalContributions ??= [];
      const existing = data.budgets.find((b) => b.id === budget.id);
      if (isEdit && !existing) {
        throw new DbHttpError(404, 'Planejamento não encontrado.');
      }
      if (isEdit && existing?.month && existing.month !== budget.month) {
        budget.id = `bud_${crypto.randomUUID()}`;
        isEdit = false;
      }
      const duplicate = data.budgets.some(
        (b) =>
          b.id !== budget.id &&
          b.category === budget.category &&
          (b.month ?? budget.month) === budget.month
      );
      if (duplicate) throw new DbHttpError(409, DUPLICATE_MESSAGE);
      if (isEdit) {
        data.budgets = data.budgets.map((b) => (b.id === budget.id ? budget : b));
      } else {
        data.budgets.push(budget);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return budget;
    }

    /** Copia o vigente do mês anterior para o mês destino (idempotente). */
    async copyBudgetsFromPreviousMonth(
      userId: string,
      targetMonth: string,
      inputs: Array<Omit<Budget, 'id'>>
    ): Promise<{ created: Budget[]; skipped: number }> {
      const created: Budget[] = [];
      let skipped = 0;
      for (const input of inputs) {
        try {
          created.push(
            await this.upsertBudget(
              userId,
              { ...input, id: `bud_${crypto.randomUUID()}`, month: targetMonth },
              false
            )
          );
        } catch (err) {
          if (err instanceof DbHttpError && err.statusCode === 409) {
            skipped += 1;
            continue;
          }
          throw err;
        }
      }
      return { created, skipped };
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

export { mapRowToBudget };
