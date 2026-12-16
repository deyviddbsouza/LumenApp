import crypto from 'crypto';
import type { CustomCategory } from '../../src/types/lumen.ts';
import { FALLBACK_CATEGORY, countCategoryUsage, moveCategoryRecordsToFallback, renameCategoryInRecords, validateCategoryInput, type CategoryUsage } from '../../src/utils/categories.ts';
import { DbHttpError, throwIfRestError, assertSafeId } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de categorias personalizadas. */
export function withCategories<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- CUSTOM CATEGORIES ---------------- */
    async listCategories(userId: string): Promise<CustomCategory[]> {
      const data = await this.getUserData(userId);
      return data.categories ?? [];
    }

    async createCategory(
      userId: string,
      input: { name?: unknown; kind?: unknown; icon?: unknown }
    ): Promise<CustomCategory> {
      const existing = await this.listCategories(userId);
      const validated = validateCategoryInput(input, existing);
      if (typeof validated === 'string') {
        throw new DbHttpError(400, validated);
      }
      const category: CustomCategory = {
        id: `cat_${crypto.randomUUID()}`,
        ...validated,
        createdAt: new Date().toISOString(),
      };

      if (this.isPostgresActive() && this.pool) {
        try {
          await this.pool.query(
            `INSERT INTO public.lumen_categories (id, user_id, name, kind, icon, updated_at)
             VALUES ($1, $2, $3, $4, $5, NOW())`,
            [category.id, userId, category.name, category.kind, category.icon]
          );
        } catch (err) {
          if ((err as { code?: string }).code === '23505') {
            throw new DbHttpError(
              409,
              `Você já tem uma categoria chamada “${category.name}”.`
            );
          }
          throw err;
        }
        return category;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_categories')
          .insert({
            id: category.id,
            user_id: userId,
            name: category.name,
            kind: category.kind,
            icon: category.icon,
            updated_at: new Date().toISOString(),
          });
        if (error?.code === '23505') {
          throw new DbHttpError(
            409,
            `Você já tem uma categoria chamada “${category.name}”.`
          );
        }
        throwIfRestError(error, 'Erro ao criar categoria');
        return category;
      }

      const data = this.getLocalData(userId);
      data.categories = [...(data.categories ?? []), category];
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return category;
    }

    /**
     * Edita nome/ícone. O tipo é imutável (registros já usam o nome com o
     * tipo atual). Renomear atualiza lançamentos, assinaturas e orçamentos
     * que usam o nome antigo — em transação no Postgres; no REST, registros
     * primeiro e a categoria por último, para uma nova tentativa completar
     * o que faltou sem duplicar.
     */
    async updateCategory(
      userId: string,
      categoryId: string,
      input: { name?: unknown; kind?: unknown; icon?: unknown }
    ): Promise<CustomCategory> {
      assertSafeId(categoryId, 'categoria');
      const data = await this.getUserData(userId);
      const existing = data.categories ?? [];
      const current = existing.find((c) => c.id === categoryId);
      if (!current) {
        throw new DbHttpError(404, 'Categoria não encontrada.');
      }
      const validated = validateCategoryInput(
        { ...input, kind: input.kind ?? current.kind },
        existing,
        categoryId
      );
      if (typeof validated === 'string') {
        throw new DbHttpError(400, validated);
      }
      if (validated.kind !== current.kind) {
        throw new DbHttpError(
          400,
          'O tipo da categoria (receita/despesa) não pode ser alterado. Crie outra categoria se precisar.'
        );
      }
      const updated: CustomCategory = { ...current, ...validated };
      const renamed = validated.name !== current.name;

      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const res = await client.query(
            `UPDATE public.lumen_categories
             SET name = $1, icon = $2, updated_at = NOW()
             WHERE id = $3 AND user_id = $4`,
            [updated.name, updated.icon, categoryId, userId]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Categoria não encontrada.');
          }
          if (renamed) {
            await client.query(
              `UPDATE public.lumen_transactions SET category = $1, updated_at = NOW()
               WHERE user_id = $2 AND type <> 'transfer' AND lower(category) = lower($3)`,
              [updated.name, userId, current.name]
            );
            await client.query(
              `UPDATE public.lumen_subscriptions SET category = $1, updated_at = NOW()
               WHERE user_id = $2 AND lower(category) = lower($3)`,
              [updated.name, userId, current.name]
            );
            await client.query(
              `UPDATE public.lumen_budgets SET category = $1, updated_at = NOW()
               WHERE user_id = $2 AND lower(category) = lower($3)`,
              [updated.name, userId, current.name]
            );
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          if ((err as { code?: string }).code === '23505') {
            throw new DbHttpError(
              409,
              `Você já tem uma categoria chamada “${updated.name}”.`
            );
          }
          throw err;
        } finally {
          client.release();
        }
        return updated;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const nowIso = new Date().toISOString();
        if (renamed) {
          // Nome validado sem curingas (% _ \), então ilike é exato
          // ignorando maiúsculas.
          const txRes = await admin
            .from('lumen_transactions')
            .update({ category: updated.name, updated_at: nowIso })
            .eq('user_id', userId)
            .neq('type', 'transfer')
            .ilike('category', current.name);
          throwIfRestError(txRes.error, 'Erro ao renomear categoria nos lançamentos');
          const subRes = await admin
            .from('lumen_subscriptions')
            .update({ category: updated.name, updated_at: nowIso })
            .eq('user_id', userId)
            .ilike('category', current.name);
          throwIfRestError(subRes.error, 'Erro ao renomear categoria nas assinaturas');
          const budRes = await admin
            .from('lumen_budgets')
            .update({ category: updated.name, updated_at: nowIso })
            .eq('user_id', userId)
            .ilike('category', current.name);
          throwIfRestError(budRes.error, 'Erro ao renomear categoria no planejamento');
        }
        const { data: rows, error } = await admin
          .from('lumen_categories')
          .update({ name: updated.name, icon: updated.icon, updated_at: nowIso })
          .eq('id', categoryId)
          .eq('user_id', userId)
          .select('id');
        if (error?.code === '23505') {
          throw new DbHttpError(
            409,
            `Você já tem uma categoria chamada “${updated.name}”.`
          );
        }
        throwIfRestError(error, 'Erro ao atualizar categoria');
        if (!rows || rows.length === 0) {
          throw new DbHttpError(404, 'Categoria não encontrada.');
        }
        return updated;
      }

      // Local cru (inclui soft-deleted): renomear alcança também os
      // excluídos, para um eventual restaurar voltar com a categoria nova
      // — mesmo comportamento dos UPDATEs sem filtro de deleted_at no
      // Postgres/REST acima.
      const raw = this.getLocalData(userId);
      const renamedData = renamed
        ? renameCategoryInRecords(raw, current.name, updated.name)
        : raw;
      raw.transactions = renamedData.transactions;
      raw.subscriptions = renamedData.subscriptions;
      raw.budgets = renamedData.budgets;
      raw.categories = (raw.categories ?? []).map((c) =>
        c.id === categoryId ? updated : c
      );
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return updated;
    }

    /**
     * Exclui a categoria movendo os registros para a reserva padrão
     * ('Outros'/'Receitas') e removendo o orçamento dela. Retorna quantos
     * registros foram afetados.
     */
    async deleteCategory(
      userId: string,
      categoryId: string
    ): Promise<CategoryUsage> {
      assertSafeId(categoryId, 'categoria');
      const data = await this.getUserData(userId);
      const existing = data.categories ?? [];
      const current = existing.find((c) => c.id === categoryId);
      if (!current) {
        throw new DbHttpError(404, 'Categoria não encontrada.');
      }
      const usage = countCategoryUsage(current.name, data);

      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `UPDATE public.lumen_transactions SET category = $1, updated_at = NOW()
             WHERE user_id = $2 AND type = 'expense' AND lower(category) = lower($3)`,
            [FALLBACK_CATEGORY.expense, userId, current.name]
          );
          await client.query(
            `UPDATE public.lumen_transactions SET category = $1, updated_at = NOW()
             WHERE user_id = $2 AND type = 'income' AND lower(category) = lower($3)`,
            [FALLBACK_CATEGORY.income, userId, current.name]
          );
          await client.query(
            `UPDATE public.lumen_subscriptions SET category = $1, updated_at = NOW()
             WHERE user_id = $2 AND lower(category) = lower($3)`,
            [FALLBACK_CATEGORY.expense, userId, current.name]
          );
          await client.query(
            `DELETE FROM public.lumen_budgets
             WHERE user_id = $1 AND lower(category) = lower($2)`,
            [userId, current.name]
          );
          await client.query(
            `DELETE FROM public.lumen_categories WHERE id = $1 AND user_id = $2`,
            [categoryId, userId]
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
        return usage;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const nowIso = new Date().toISOString();
        const moveTx = async (type: 'expense' | 'income') => {
          const { error } = await admin
            .from('lumen_transactions')
            .update({ category: FALLBACK_CATEGORY[type], updated_at: nowIso })
            .eq('user_id', userId)
            .eq('type', type)
            .ilike('category', current.name);
          throwIfRestError(error, 'Erro ao mover lançamentos da categoria');
        };
        await moveTx('expense');
        await moveTx('income');
        const subRes = await admin
          .from('lumen_subscriptions')
          .update({ category: FALLBACK_CATEGORY.expense, updated_at: nowIso })
          .eq('user_id', userId)
          .ilike('category', current.name);
        throwIfRestError(subRes.error, 'Erro ao mover assinaturas da categoria');
        const budRes = await admin
          .from('lumen_budgets')
          .delete()
          .eq('user_id', userId)
          .ilike('category', current.name);
        throwIfRestError(budRes.error, 'Erro ao remover planejamento da categoria');
        const { error } = await admin
          .from('lumen_categories')
          .delete()
          .eq('id', categoryId)
          .eq('user_id', userId);
        throwIfRestError(error, 'Erro ao excluir categoria');
        return usage;
      }

      // Local cru: mover para a categoria reserva alcança também os
      // soft-deleted (idem Postgres/REST), mas a contagem de uso acima é
      // só dos visíveis.
      const raw = this.getLocalData(userId);
      const moved = moveCategoryRecordsToFallback(raw, current.name);
      raw.transactions = moved.transactions;
      raw.subscriptions = moved.subscriptions;
      raw.budgets = moved.budgets;
      raw.categories = (raw.categories ?? []).filter((c) => c.id !== categoryId);
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return usage;
    }
  };
}
