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
import { isSaneISODateString } from '../../src/utils/recurringOccurrences.ts';
import type { DbConstructor } from './base.ts';

/**
 * Aportes/desfazeres em andamento neste processo, por meta. É a
 * primeira trava contra clique duplo/concorrência na mesma
 * instância; entre instâncias quem segura é o claim condicional
 * (CAS em current_cents + updated_at) de cada operação abaixo.
 * Sem migração/RPC não existe lock distribuído de verdade — o CAS
 * garante que só um aporte baseado no mesmo estado debita, e o
 * outro recebe 409 em vez de debitar de novo.
 */
const goalOperationsInFlight = new Set<string>();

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
    /**
     * Conta vinculada precisa existir, ser do usuário e estar
     * visível (não soft-deleted): vincular a conta de outra pessoa
     * ou excluída faria o progresso ler saldo alheio/órfão.
     */
    private async assertLinkedAccountAvailable(
      userId: string,
      linkedAccountId: string
    ): Promise<void> {
      const notFound = () =>
        new DbHttpError(400, 'Conta vinculada não encontrada.');
      if (this.isPostgresActive() && this.pool) {
        try {
          const res = await this.pool.query(
            `SELECT id FROM public.lumen_accounts
             WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
            [linkedAccountId, userId]
          );
          if (res.rows.length === 0) throw notFound();
          return;
        } catch (err) {
          if (!isMissingColumnError(err)) throw err;
          const res = await this.pool.query(
            `SELECT id FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
            [linkedAccountId, userId]
          );
          if (res.rows.length === 0) throw notFound();
          return;
        }
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        let attempt = await this.supabaseAdmin
          .from('lumen_accounts')
          .select('id')
          .eq('id', linkedAccountId)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .limit(1);
        if (attempt.error && isMissingColumnError(attempt.error)) {
          attempt = await this.supabaseAdmin
            .from('lumen_accounts')
            .select('id')
            .eq('id', linkedAccountId)
            .eq('user_id', userId)
            .limit(1);
        }
        throwIfRestError(attempt.error, 'Erro ao validar conta vinculada');
        if (!attempt.data || attempt.data.length === 0) throw notFound();
        return;
      }
      const data = this.getLocalData(userId);
      if (
        !data.accounts.some(
          (a) => a.id === linkedAccountId && !a.deletedAt
        )
      ) {
        throw notFound();
      }
    }

    async upsertGoal(userId: string, goal: Goal, isEdit: boolean): Promise<Goal> {
      if (!isSaneISODateString(goal.targetDate)) {
        throw new DbHttpError(400, 'Data alvo da meta inválida.');
      }
      if (goal.linkedAccountId) {
        await this.assertLinkedAccountAvailable(userId, goal.linkedAccountId);
      } else if (goal.linkedBaselineCents !== undefined) {
        // Baseline sem vínculo é incoerente: não grava.
        goal = { ...goal, linkedBaselineCents: undefined };
      }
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

    /**
     * Versão atual da meta para o claim: current_cents + updated_at
     * lidos direto da linha (o getUserData não traz updated_at).
     * Local não tem updated_at persistido: a versão é só o current
     * e o claim é check-and-set síncrono no objeto em memória.
     */
    private async fetchGoalVersion(
      userId: string,
      goalId: string
    ): Promise<{ currentCents: number; updatedAt: unknown } | null> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `SELECT current_cents, updated_at FROM public.lumen_goals
           WHERE id = $1 AND user_id = $2`,
          [goalId, userId]
        );
        const row = res.rows[0];
        if (!row) return null;
        return {
          currentCents: Number(row.current_cents),
          updatedAt: row.updated_at,
        };
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_goals')
          .select('current_cents, updated_at')
          .eq('id', goalId)
          .eq('user_id', userId)
          .limit(1);
        throwIfRestError(error, 'Erro ao buscar meta');
        const row = (data ?? [])[0] as Record<string, unknown> | undefined;
        if (!row) return null;
        return {
          currentCents: Number(row.current_cents),
          updatedAt: row.updated_at,
        };
      }
      const goal = this.getLocalData(userId).goals.find(
        (g) => g.id === goalId
      );
      return goal
        ? { currentCents: goal.currentCents, updatedAt: null }
        : null;
    }

    /**
     * Claim condicional da meta: só grava se current_cents e
     * updated_at ainda forem os esperados (ninguém mexeu desde a
     * leitura em que o valor aplicado foi calculado). Devolve o
     * novo updated_at gravado, ou null se outra operação ganhou a
     * corrida — quem chama responde 409 SEM ter debitado nada.
     * Atualiza só current_cents/updated_at: nunca sobrescreve
     * título/alvo/vínculo com uma cópia velha da meta inteira.
     */
    private async claimGoalCurrent(
      userId: string,
      goalId: string,
      expected: { currentCents: number; updatedAt: unknown },
      nextCurrentCents: number
    ): Promise<{ claimedUpdatedAt: unknown } | null> {
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_goals
           SET current_cents = $1, updated_at = NOW()
           WHERE id = $2 AND user_id = $3
             AND current_cents = $4 AND updated_at = $5
           RETURNING updated_at`,
          [
            nextCurrentCents,
            goalId,
            userId,
            expected.currentCents,
            expected.updatedAt,
          ]
        );
        if (res.rows.length === 0) return null;
        return { claimedUpdatedAt: res.rows[0].updated_at };
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const nowIso = new Date().toISOString();
        const { data, error } = await this.supabaseAdmin
          .from('lumen_goals')
          .update({ current_cents: nextCurrentCents, updated_at: nowIso })
          .eq('id', goalId)
          .eq('user_id', userId)
          .eq('current_cents', expected.currentCents)
          .eq('updated_at', String(expected.updatedAt))
          .select('id, updated_at');
        throwIfRestError(error, 'Erro ao registrar aporte na meta');
        if (!data || data.length === 0) return null;
        return {
          claimedUpdatedAt:
            (data[0] as Record<string, unknown>).updated_at ?? nowIso,
        };
      }
      const data = this.getLocalData(userId);
      const goal = data.goals.find((g) => g.id === goalId);
      if (!goal || goal.currentCents !== expected.currentCents) return null;
      goal.currentCents = nextCurrentCents;
      this.saveLocal();
      return { claimedUpdatedAt: null };
    }

    /**
     * Desfaz um claim (compensação quando o lançamento/histórico
     * falha depois): CAS de volta ao estado esperado, só se a meta
     * ainda estiver exatamente como o claim deixou.
     */
    private async releaseGoalClaim(
      userId: string,
      goalId: string,
      expected: { currentCents: number; updatedAt: unknown },
      claimedCurrentCents: number,
      claimedUpdatedAt: unknown
    ): Promise<boolean> {
      try {
        const released = await this.claimGoalCurrent(
          userId,
          goalId,
          { currentCents: claimedCurrentCents, updatedAt: claimedUpdatedAt },
          expected.currentCents
        );
        return released !== null;
      } catch {
        return false;
      }
    }

    /**
     * Ajuste relativo de current_cents com CAS e retry curto: usado
     * no Desfazer, onde o decremento é relativo ao valor de agora
     * (um aporte concorrente não pode ser apagado pelo decremento).
     */
    private async adjustGoalCurrentCas(
      userId: string,
      goalId: string,
      deltaCents: number
    ): Promise<void> {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const version = await this.fetchGoalVersion(userId, goalId);
        if (!version) throw new DbHttpError(404, 'Meta não encontrada.');
        const next = Math.max(0, version.currentCents + deltaCents);
        const claimed = await this.claimGoalCurrent(
          userId,
          goalId,
          version,
          next
        );
        if (claimed) return;
      }
      throw new DbHttpError(
        409,
        'A meta mudou durante a operação. Tente de novo.'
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
     *
     * Concorrência: o claim condicional (CAS em current_cents +
     * updated_at) acontece ANTES de debitar qualquer conta. Dois
     * aportes baseados no mesmo estado: um reivindica, o outro
     * recebe 409 sem debitar — nada de debitar 2× e creditar 1×, nem
     * passar do alvo. Falha depois do claim compensa (apaga o
     * lançamento criado e devolve o claim). Aporte-transferência
     * (não soma em current_cents) reivindica pelo updated_at e
     * reconfere o saldo da vinculada depois do claim, reduzindo o
     * aplicado ao que ainda falta; sem RPC/migração resta uma
     * janela residual entre claim e lançamento em outra instância
     * começando exatamente nesse intervalo — o teto pode passar
     * pelo valor do aporte concorrente, nunca debitar sem registrar.
     */
    async contributeGoal(
      userId: string,
      goalId: string,
      amountCents: number,
      options: ContributeGoalOptions = {}
    ): Promise<ContributeGoalResult> {
      const lockKey = `${userId}:${goalId}`;
      if (goalOperationsInFlight.has(lockKey)) {
        throw new DbHttpError(
          409,
          'Já há um aporte em andamento para esta meta. Aguarde e tente de novo.'
        );
      }
      goalOperationsInFlight.add(lockKey);
      try {
        return await this.contributeGoalClaimed(
          userId,
          goalId,
          amountCents,
          options
        );
      } finally {
        goalOperationsInFlight.delete(lockKey);
      }
    }

    private async contributeGoalClaimed(
      userId: string,
      goalId: string,
      amountCents: number,
      options: ContributeGoalOptions
    ): Promise<ContributeGoalResult> {
      const date = options.date ?? new Date().toISOString().slice(0, 10);
      if (!isSaneISODateString(date)) {
        throw new DbHttpError(400, 'Data do aporte inválida.');
      }
      const version = await this.fetchGoalVersion(userId, goalId);
      if (!version) throw new DbHttpError(404, 'Meta não encontrada.');
      const { goal, linkedBalanceCents, accountIds } =
        await this.loadGoalContext(userId, goalId);
      if (goal.currentCents !== version.currentCents) {
        throw new DbHttpError(
          409,
          'A meta mudou durante o aporte. Tente de novo.'
        );
      }
      const recordOnly = !options.accountId;

      if (amountCents < 0) {
        const { nextCurrentCents, appliedCents } = applyGoalContribution(
          goal,
          amountCents
        );
        const claim = await this.claimGoalCurrent(
          userId,
          goalId,
          version,
          nextCurrentCents
        );
        if (!claim) {
          throw new DbHttpError(
            409,
            'A meta mudou durante o aporte. Tente de novo.'
          );
        }
        const record: GoalContributionRecord = {
          id: `gcon_${crypto.randomUUID()}`,
          goalId,
          amountCents: appliedCents,
          date,
          recordOnly: true,
        };
        try {
          await this.insertContributionRecord(userId, record);
        } catch (err) {
          await this.releaseGoalClaim(
            userId,
            goalId,
            version,
            nextCurrentCents,
            claim.claimedUpdatedAt
          );
          throw err;
        }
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
      if (
        options.accountId &&
        goal.linkedAccountId &&
        !accountIds.has(goal.linkedAccountId)
      ) {
        // Vinculada soft-deleted/inexistente: transferir para ela
        // criaria lançamento órfão e progresso fantasma.
        throw new DbHttpError(
          400,
          'A conta vinculada à meta não está disponível. Restaure a conta ou desvincule a meta.'
        );
      }

      const effective = goalEffectiveCurrentCents(goal, linkedBalanceCents);
      let appliedCents = Math.min(
        amountCents,
        Math.max(0, goal.targetCents - effective)
      );
      if (appliedCents <= 0) {
        return { appliedCents: 0, recordOnly };
      }

      // Transferência para a vinculada NÃO soma em currentCents:
      // o progresso vem da variação do saldo dela. O claim mesmo
      // assim grava (updated_at novo) para serializar pelo CAS.
      const incrementsManual = recordOnly || !goal.linkedAccountId;
      const nextCurrentCents = incrementsManual
        ? goal.currentCents + appliedCents
        : goal.currentCents;
      const claim = await this.claimGoalCurrent(
        userId,
        goalId,
        version,
        nextCurrentCents
      );
      if (!claim) {
        throw new DbHttpError(
          409,
          'A meta mudou durante o aporte. Tente de novo.'
        );
      }

      let transaction: Transaction | undefined;
      try {
        let goalForTx = goal;
        if (!incrementsManual) {
          // Reconfere depois do claim: um aporte concorrente que
          // já lançou reduziu o que falta — aplica só o restante.
          const fresh = await this.loadGoalContext(userId, goalId);
          if (
            fresh.goal.linkedAccountId !== goal.linkedAccountId ||
            !fresh.accountIds.has(options.accountId!) ||
            (fresh.goal.linkedAccountId &&
              !fresh.accountIds.has(fresh.goal.linkedAccountId))
          ) {
            throw new DbHttpError(
              409,
              'A meta mudou durante o aporte. Tente de novo.'
            );
          }
          const freshEffective = goalEffectiveCurrentCents(
            fresh.goal,
            fresh.linkedBalanceCents
          );
          appliedCents = Math.min(
            appliedCents,
            Math.max(0, fresh.goal.targetCents - freshEffective)
          );
          goalForTx = fresh.goal;
          if (appliedCents <= 0) {
            await this.releaseGoalClaim(
              userId,
              goalId,
              version,
              nextCurrentCents,
              claim.claimedUpdatedAt
            );
            return { appliedCents: 0, recordOnly };
          }
        }
        if (options.accountId) {
          transaction = {
            id: `tx_${crypto.randomUUID()}`,
            title: `Aporte meta: ${goalForTx.title}`,
            amountCents: appliedCents,
            type: goalForTx.linkedAccountId ? 'transfer' : 'expense',
            category: 'Metas',
            accountId: options.accountId,
            targetAccountId: goalForTx.linkedAccountId,
            date,
            status: 'paid',
            notes: 'Aporte em meta pelo Planejamento',
          };
          await this.upsertTransaction(userId, transaction, false);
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
        // Compensação completa ou erro honesto: apaga o lançamento
        // criado e devolve o claim. Se nem compensar der, o erro
        // diz que pode ter sobrado efeito — nada some em silêncio.
        let compensated = true;
        if (transaction) {
          try {
            await this.deleteTransaction(userId, transaction.id);
          } catch {
            compensated = false;
          }
        }
        if (compensated) {
          compensated = await this.releaseGoalClaim(
            userId,
            goalId,
            version,
            nextCurrentCents,
            claim.claimedUpdatedAt
          );
        }
        if (!compensated) {
          throw new DbHttpError(
            500,
            'O aporte falhou e não foi possível desfazer tudo automaticamente. Confira a meta e os lançamentos antes de tentar de novo.'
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
     *
     * Concorrência: o claim é a transição condicional
     * reversed_at NULL → agora, feita ANTES de mexer em dinheiro —
     * dois Desfazer simultâneos: um reivindica, o outro recebe 409
     * sem decrementar de novo. Erro no meio compensa (restaura o
     * lançamento e desmarca a reversão) em vez de ignorar.
     */
    async undoGoalContribution(
      userId: string,
      goalId: string,
      contributionId: string
    ): Promise<ContributeGoalResult> {
      const lockKey = `${userId}:${goalId}`;
      if (goalOperationsInFlight.has(lockKey)) {
        throw new DbHttpError(
          409,
          'Já há uma operação em andamento para esta meta. Aguarde e tente de novo.'
        );
      }
      goalOperationsInFlight.add(lockKey);
      try {
        return await this.undoGoalContributionClaimed(
          userId,
          goalId,
          contributionId
        );
      } finally {
        goalOperationsInFlight.delete(lockKey);
      }
    }

    private async claimContributionReversal(
      userId: string,
      contributionId: string
    ): Promise<string | null> {
      const nowIso = new Date().toISOString();
      if (this.isPostgresActive() && this.pool) {
        const res = await this.pool.query(
          `UPDATE public.lumen_goal_contributions
           SET reversed_at = $1, updated_at = NOW()
           WHERE id = $2 AND user_id = $3 AND reversed_at IS NULL
           RETURNING id`,
          [nowIso, contributionId, userId]
        );
        return res.rows.length > 0 ? nowIso : null;
      }
      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const { data, error } = await this.supabaseAdmin
          .from('lumen_goal_contributions')
          .update({ reversed_at: nowIso, updated_at: nowIso })
          .eq('id', contributionId)
          .eq('user_id', userId)
          .is('reversed_at', null)
          .select('id');
        throwIfRestError(error, 'Erro ao desfazer aporte');
        return data && data.length > 0 ? nowIso : null;
      }
      const local = this.getLocalData(userId);
      const record = (local.goalContributions ?? []).find(
        (c) => c.id === contributionId
      );
      if (!record || record.reversedAt) return null;
      record.reversedAt = nowIso;
      this.saveLocal();
      return nowIso;
    }

    private async releaseContributionReversal(
      userId: string,
      contributionId: string,
      claimedReversedAt: string
    ): Promise<boolean> {
      try {
        if (this.isPostgresActive() && this.pool) {
          const res = await this.pool.query(
            `UPDATE public.lumen_goal_contributions
             SET reversed_at = NULL, updated_at = NOW()
             WHERE id = $1 AND user_id = $2 AND reversed_at = $3
             RETURNING id`,
            [contributionId, userId, claimedReversedAt]
          );
          return res.rows.length > 0;
        }
        if (this.isSupabaseRestActive() && this.supabaseAdmin) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_goal_contributions')
            .update({
              reversed_at: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', contributionId)
            .eq('user_id', userId)
            .eq('reversed_at', claimedReversedAt)
            .select('id');
          throwIfRestError(error, 'Erro ao desfazer aporte');
          return Boolean(data && data.length > 0);
        }
        const local = this.getLocalData(userId);
        const record = (local.goalContributions ?? []).find(
          (c) => c.id === contributionId
        );
        if (!record || record.reversedAt !== claimedReversedAt) return false;
        delete record.reversedAt;
        this.saveLocal();
        return true;
      } catch {
        return false;
      }
    }

    private async undoGoalContributionClaimed(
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
      const claimedReversedAt = await this.claimContributionReversal(
        userId,
        contributionId
      );
      if (!claimedReversedAt) {
        throw new DbHttpError(
          409,
          'Este aporte já está sendo desfeito. Tente de novo.'
        );
      }
      const incrementedManual = record.recordOnly || !goal.linkedAccountId;
      let transactionDeleted = false;
      try {
        if (record.transactionId) {
          await this.deleteTransaction(userId, record.transactionId);
          transactionDeleted = true;
        }
        if (incrementedManual && record.amountCents > 0) {
          await this.adjustGoalCurrentCas(
            userId,
            goalId,
            -record.amountCents
          );
        }
      } catch (err) {
        let compensated = true;
        if (transactionDeleted && record.transactionId) {
          try {
            await this.restoreTransaction(userId, record.transactionId);
          } catch {
            compensated = false;
          }
        }
        if (compensated) {
          compensated = await this.releaseContributionReversal(
            userId,
            contributionId,
            claimedReversedAt
          );
        }
        if (!compensated) {
          throw new DbHttpError(
            500,
            'O Desfazer falhou e não foi possível desfazer tudo automaticamente. Confira a meta e os lançamentos antes de tentar de novo.'
          );
        }
        throw err;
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
