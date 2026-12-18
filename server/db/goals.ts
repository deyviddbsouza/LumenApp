import type {
  Goal,
  GoalContributionRecord,
  Transaction,
} from '../../src/types/lumen.ts';
import {
  DbHttpError,
  isMissingColumnError,
  mapRowToGoal,
  throwIfRestError,
} from './shared.ts';
import {
  applyGoalContribution,
  goalEffectiveCurrentCents,
} from '../../src/utils/planningInsights.ts';
import type { DbConstructor } from './base.ts';

export interface ContributeGoalOptions {
  /** Conta debitada; ausente = só registro. */
  accountId?: string;
  date?: string;
}

export interface ContributeGoalResult {
  appliedCents: number;
  contributionId?: string;
  transactionId?: string;
  recordOnly: boolean;
}

/** Saldo pago de uma conta (mesma regra da UI, sem importar a UI). */
function accountBalanceCents(
  account: { id: string; initialBalanceCents: number },
  transactions: Transaction[]
): number {
  let balance = account.initialBalanceCents;
  for (const tx of transactions) {
    if (tx.status !== 'paid' || tx.deletedAt) continue;
    if (tx.type === 'transfer') {
      if (tx.accountId === account.id) balance -= tx.amountCents;
      if (tx.targetAccountId === account.id) balance += tx.amountCents;
      continue;
    }
    if (tx.cardId) continue;
    if (tx.accountId === account.id) {
      balance += tx.type === 'income' ? tx.amountCents : -tx.amountCents;
    }
  }
  return balance;
}

/** Repositório de metas e aportes. */
export function withGoals<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- GOALS ---------------- */
    async upsertGoal(userId: string, goal: Goal, isEdit: boolean): Promise<Goal> {
      if (this.isPostgresActive() && this.pool) {
        const run = async (withLink: boolean) => {
          if (isEdit) {
            const res = withLink
              ? await this.pool!.query(
                  `UPDATE public.lumen_goals
                   SET title = $1, target_cents = $2, current_cents = $3,
                       monthly_target_cents = $4, target_date = $5,
                       linked_account_id = $6, linked_baseline_cents = $7,
                       updated_at = NOW()
                   WHERE id = $8 AND user_id = $9`,
                  [
                    goal.title, goal.targetCents, goal.currentCents,
                    goal.monthlyTargetCents, goal.targetDate,
                    goal.linkedAccountId ?? null,
                    goal.linkedBaselineCents ?? null,
                    goal.id, userId,
                  ]
                )
              : await this.pool!.query(
                  `UPDATE public.lumen_goals
                   SET title = $1, target_cents = $2, current_cents = $3,
                       monthly_target_cents = $4, target_date = $5, updated_at = NOW()
                   WHERE id = $6 AND user_id = $7`,
                  [
                    goal.title, goal.targetCents, goal.currentCents,
                    goal.monthlyTargetCents, goal.targetDate, goal.id, userId,
                  ]
                );
            if ((res.rowCount ?? 0) === 0) {
              throw new DbHttpError(404, 'Meta não encontrada.');
            }
          } else if (withLink) {
            await this.pool!.query(
              `INSERT INTO public.lumen_goals
                 (id, user_id, title, target_cents, current_cents,
                  monthly_target_cents, target_date, linked_account_id,
                  linked_baseline_cents, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())`,
              [
                goal.id, userId, goal.title, goal.targetCents,
                goal.currentCents, goal.monthlyTargetCents, goal.targetDate,
                goal.linkedAccountId ?? null,
                goal.linkedBaselineCents ?? null,
              ]
            );
          } else {
            await this.pool!.query(
              `INSERT INTO public.lumen_goals
                 (id, user_id, title, target_cents, current_cents,
                  monthly_target_cents, target_date, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
              [
                goal.id, userId, goal.title, goal.targetCents,
                goal.currentCents, goal.monthlyTargetCents, goal.targetDate,
              ]
            );
          }
        };
        try {
          await run(true);
        } catch (err) {
          if (!isMissingColumnError(err)) throw err;
          await run(false); // migração 014 pendente
        }
        return goal;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload: Record<string, unknown> = {
          id: goal.id,
          user_id: userId,
          title: goal.title,
          target_cents: goal.targetCents,
          current_cents: goal.currentCents,
          monthly_target_cents: goal.monthlyTargetCents,
          target_date: goal.targetDate,
          linked_account_id: goal.linkedAccountId ?? null,
          linked_baseline_cents: goal.linkedBaselineCents ?? null,
          updated_at: new Date().toISOString(),
        };
        const attempt = (body: Record<string, unknown>) =>
          isEdit
            ? this.supabaseAdmin!
                .from('lumen_goals')
                .update(body)
                .eq('id', goal.id)
                .eq('user_id', userId)
                .select('id')
            : this.supabaseAdmin!.from('lumen_goals').insert(body).select('id');
        let { data, error } = await attempt(payload);
        if (error && isMissingColumnError(error)) {
          const legacy = { ...payload };
          delete legacy.linked_account_id;
          delete legacy.linked_baseline_cents;
          ({ data, error } = await attempt(legacy));
        }
        throwIfRestError(
          error,
          isEdit ? 'Erro ao atualizar meta' : 'Erro ao criar meta'
        );
        if (isEdit && (!data || data.length === 0)) {
          throw new DbHttpError(404, 'Meta não encontrada.');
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

    /** Meta + saldo da conta vinculada (para progresso efetivo). */
    private async loadGoalContext(
      userId: string,
      goalId: string
    ): Promise<{
      goal: Goal;
      linkedBalanceCents: number | null;
      accountIds: Set<string>;
    }> {
      const data = await this.getUserData(userId);
      const goal = data.goals.find((g) => g.id === goalId);
      if (!goal) throw new DbHttpError(404, 'Meta não encontrada.');
      const linked = goal.linkedAccountId
        ? data.accounts.find((a) => a.id === goal.linkedAccountId)
        : undefined;
      return {
        goal,
        linkedBalanceCents: linked
          ? accountBalanceCents(linked, data.transactions)
          : null,
        accountIds: new Set(data.accounts.map((a) => a.id)),
      };
    }

    private async setGoalCurrentCents(
      userId: string,
      goal: Goal,
      nextCurrentCents: number
    ): Promise<void> {
      await this.upsertGoal(
        userId,
        { ...goal, currentCents: nextCurrentCents },
        true
      );
    }

    private async insertContributionRecord(
      userId: string,
      record: GoalContributionRecord
    ): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool
          .query(
            `INSERT INTO public.lumen_goal_contributions
               (id, user_id, goal_id, amount_cents, date, account_id,
                transaction_id, record_only, reversed_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
             ON CONFLICT (id) DO NOTHING`,
            [
              record.id, userId, record.goalId, record.amountCents,
              record.date, record.accountId ?? null,
              record.transactionId ?? null, record.recordOnly,
              record.reversedAt ?? null,
            ]
          )
          .catch((err: unknown) => {
            // Migração 014 pendente: aporte vale, histórico não persiste.
            if ((err as { code?: string })?.code === '42P01') return;
            throw err;
          });
        return;
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_goal_contributions')
          .insert({
            id: record.id,
            user_id: userId,
            goal_id: record.goalId,
            amount_cents: record.amountCents,
            date: record.date,
            account_id: record.accountId ?? null,
            transaction_id: record.transactionId ?? null,
            record_only: record.recordOnly,
            reversed_at: record.reversedAt ?? null,
            updated_at: new Date().toISOString(),
          });
        if (
          error &&
          error.code !== 'PGRST205' &&
          error.code !== '42P01'
        ) {
          throwIfRestError(error, 'Erro ao registrar aporte');
        }
        return;
      }
      const data = this.getLocalData(userId);
      data.goalContributions = [
        record,
        ...(data.goalContributions ?? []).filter((c) => c.id !== record.id),
      ];
      this.saveLocal();
    }

    /**
     * Aporte numa meta. Com accountId, movimenta dinheiro de verdade:
     * transferência para a conta vinculada (progresso sobe pela
     * variação do saldo, sem dupla contagem) ou despesa da conta
     * (progresso sobe em currentCents). Sem conta, é só registro —
     * rotulado assim no histórico e na UI. O valor aplicado é
     * limitado ao que falta para o alvo (progresso efetivo).
     * Negativo é o Desfazer legado (sem vínculo): só mexe no registro.
     */
    async contributeGoal(
      userId: string,
      goalId: string,
      amountCents: number,
      options: ContributeGoalOptions = {}
    ): Promise<ContributeGoalResult> {
      const { goal, linkedBalanceCents, accountIds } =
        await this.loadGoalContext(userId, goalId);
      const date = options.date ?? new Date().toISOString().slice(0, 10);
      const recordOnly = !options.accountId;

      if (amountCents < 0) {
        const { nextCurrentCents, appliedCents } = applyGoalContribution(
          goal,
          amountCents
        );
        await this.setGoalCurrentCents(userId, goal, nextCurrentCents);
        const record: GoalContributionRecord = {
          id: `gcon_${crypto.randomUUID()}`,
          goalId,
          amountCents: appliedCents,
          date,
          recordOnly: true,
        };
        await this.insertContributionRecord(userId, record);
        return { appliedCents, contributionId: record.id, recordOnly: true };
      }

      if (options.accountId && !accountIds.has(options.accountId)) {
        throw new DbHttpError(400, 'Conta do aporte não encontrada.');
      }
      if (options.accountId && options.accountId === goal.linkedAccountId) {
        throw new DbHttpError(
          400,
          'O aporte não pode debitar a própria conta vinculada à meta. Escolha outra conta ou registre sem movimentar.'
        );
      }

      const effective = goalEffectiveCurrentCents(goal, linkedBalanceCents);
      const appliedCents = Math.min(
        amountCents,
        Math.max(0, goal.targetCents - effective)
      );
      if (appliedCents <= 0) {
        return { appliedCents: 0, recordOnly };
      }

      let transaction: Transaction | undefined;
      if (options.accountId) {
        transaction = {
          id: `tx_${crypto.randomUUID()}`,
          title: `Aporte meta: ${goal.title}`,
          amountCents: appliedCents,
          type: goal.linkedAccountId ? 'transfer' : 'expense',
          category: 'Metas',
          accountId: options.accountId,
          targetAccountId: goal.linkedAccountId,
          date,
          status: 'paid',
          notes: 'Aporte em meta pelo Planejamento',
        };
        await this.upsertTransaction(userId, transaction, false);
      }

      try {
        // Transferência para a vinculada NÃO soma em currentCents:
        // o progresso vem da variação do saldo dela.
        const incrementsManual = recordOnly || !goal.linkedAccountId;
        if (incrementsManual) {
          await this.setGoalCurrentCents(
            userId,
            goal,
            goal.currentCents + appliedCents
          );
        }
        const record: GoalContributionRecord = {
          id: `gcon_${crypto.randomUUID()}`,
          goalId,
          amountCents: appliedCents,
          date,
          accountId: options.accountId,
          transactionId: transaction?.id,
          recordOnly,
        };
        await this.insertContributionRecord(userId, record);
        return {
          appliedCents,
          contributionId: record.id,
          transactionId: transaction?.id,
          recordOnly,
        };
      } catch (err) {
        // Reverte o lançamento se a meta/histórico falhar depois dele.
        if (transaction) {
          await this.deleteTransaction(userId, transaction.id).catch(
            () => {}
          );
        }
        throw err;
      }
    }

    /**
     * Desfaz um aporte pelo id do histórico: apaga o lançamento
     * criado (saldo volta), reverte currentCents quando ele tinha
     * somado e marca o registro como revertido. Idempotente: aporte
     * já revertido devolve 0 sem mexer em nada.
     */
    async undoGoalContribution(
      userId: string,
      goalId: string,
      contributionId: string
    ): Promise<ContributeGoalResult> {
      const data = await this.getUserData(userId);
      const goal = data.goals.find((g) => g.id === goalId);
      if (!goal) throw new DbHttpError(404, 'Meta não encontrada.');
      const record = (data.goalContributions ?? []).find(
        (c) => c.id === contributionId && c.goalId === goalId
      );
      if (!record) {
        throw new DbHttpError(404, 'Aporte não encontrado.');
      }
      if (record.reversedAt) {
        return { appliedCents: 0, contributionId, recordOnly: record.recordOnly };
      }
      if (record.transactionId) {
        await this.deleteTransaction(userId, record.transactionId).catch(
          () => {}
        );
      }
      const incrementedManual = record.recordOnly || !goal.linkedAccountId;
      if (incrementedManual && record.amountCents > 0) {
        await this.setGoalCurrentCents(
          userId,
          goal,
          Math.max(0, goal.currentCents - record.amountCents)
        );
      }
      const reversed: GoalContributionRecord = {
        ...record,
        reversedAt: new Date().toISOString(),
      };
      if (this.isPostgresActive() && this.pool) {
        await this.pool.query(
          `UPDATE public.lumen_goal_contributions
           SET reversed_at = $1, updated_at = NOW()
           WHERE id = $2 AND user_id = $3`,
          [reversed.reversedAt, contributionId, userId]
        );
      } else if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { error } = await this.supabaseAdmin
          .from('lumen_goal_contributions')
          .update({
            reversed_at: reversed.reversedAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', contributionId)
          .eq('user_id', userId);
        throwIfRestError(error, 'Erro ao desfazer aporte');
      } else {
        const local = this.getLocalData(userId);
        local.goalContributions = (local.goalContributions ?? []).map((c) =>
          c.id === contributionId ? reversed : c
        );
        this.saveLocal();
      }
      return {
        appliedCents: -record.amountCents,
        contributionId,
        transactionId: record.transactionId,
        recordOnly: record.recordOnly,
      };
    }

    async deleteGoal(userId: string, goalId: string): Promise<void> {
      if (this.isPostgresActive() && this.pool) {
        await this.pool
          .query(
            `DELETE FROM public.lumen_goal_contributions WHERE goal_id = $1 AND user_id = $2`,
            [goalId, userId]
          )
          .catch((err: unknown) => {
            if ((err as { code?: string })?.code !== '42P01') throw err;
          });
        await this.pool.query(
          `DELETE FROM public.lumen_goals WHERE id = $1 AND user_id = $2`,
          [goalId, userId]
        );
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        await this.supabaseAdmin
          .from('lumen_goal_contributions')
          .delete()
          .eq('goal_id', goalId)
          .eq('user_id', userId);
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
      data.goalContributions = (data.goalContributions ?? []).filter(
        (c) => c.goalId !== goalId
      );
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls.from('lumen_goals').delete().eq('id', goalId).eq('user_id', userId);
      }
    }
  };
}

export { mapRowToGoal };
