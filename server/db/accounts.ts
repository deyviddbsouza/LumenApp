import type { Account } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Repositório de contas (inclui ajuste de saldo via transação). */
export function withAccounts<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    /* ---------------- ACCOUNTS ---------------- */
    async upsertAccount(
      userId: string,
      account: Account,
      isEdit: boolean
    ): Promise<Account> {
      if (this.isPostgresActive() && this.pool) {
        if (isEdit) {
          const res = await this.pool.query(
            `UPDATE public.lumen_accounts
             SET name = $1, institution = $2, kind = $3, initial_balance_cents = $4, yield_label = $5, updated_at = NOW()
             WHERE id = $6 AND user_id = $7`,
            [
              account.name,
              account.institution,
              account.kind,
              account.initialBalanceCents,
              account.yieldLabel ?? null,
              account.id,
              userId,
            ]
          );
          if ((res.rowCount ?? 0) === 0) {
            throw new DbHttpError(404, 'Conta não encontrada.');
          }
        } else {
          await this.pool.query(
            `INSERT INTO public.lumen_accounts (id, user_id, name, institution, kind, initial_balance_cents, yield_label, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [
              account.id,
              userId,
              account.name,
              account.institution,
              account.kind,
              account.initialBalanceCents,
              account.yieldLabel ?? null,
            ]
          );
        }
        return account;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const payload = {
          id: account.id,
          user_id: userId,
          name: account.name,
          institution: account.institution,
          kind: account.kind,
          initial_balance_cents: account.initialBalanceCents,
          yield_label: account.yieldLabel ?? null,
          updated_at: new Date().toISOString(),
        };
        if (isEdit) {
          const { data, error } = await this.supabaseAdmin
            .from('lumen_accounts')
            .update(payload)
            .eq('id', account.id)
            .eq('user_id', userId)
            .select('id');
          throwIfRestError(error, 'Erro ao atualizar conta');
          if (!data || data.length === 0) {
            throw new DbHttpError(404, 'Conta não encontrada.');
          }
        } else {
          const { error } = await this.supabaseAdmin
            .from('lumen_accounts')
            .insert(payload);
          throwIfRestError(error, 'Erro ao criar conta');
        }
        return account;
      }

      const data = this.getLocalData(userId);
      if (isEdit) {
        if (!data.accounts.some((a) => a.id === account.id)) {
          throw new DbHttpError(404, 'Conta não encontrada.');
        }
        data.accounts = data.accounts.map((a) => (a.id === account.id ? account : a));
      } else {
        data.accounts.push(account);
      }
      this.saveLocal();
      await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      return account;
    }

    // Excluir conta apaga de vez os lançamentos vinculados (inclusive
    // soft-deleted): sem a conta, restaurar não faria sentido.
    async deleteAccount(userId: string, accountId: string): Promise<void> {
      assertSafeId(accountId, 'Conta');
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `DELETE FROM public.lumen_transactions WHERE user_id = $1 AND (account_id = $2 OR target_account_id = $2)`,
            [userId, accountId]
          );
          await client.query(
            `UPDATE public.lumen_subscriptions SET account_id = NULL, updated_at = NOW() WHERE user_id = $1 AND account_id = $2`,
            [userId, accountId]
          );
          await client.query(
            `DELETE FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
            [accountId, userId]
          );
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
        // Sem transação no PostgREST: ordem segura + erro propagado em cada passo.
        const txDelete = await this.supabaseAdmin
          .from('lumen_transactions')
          .delete()
          .eq('user_id', userId)
          .or(`account_id.eq.${accountId},target_account_id.eq.${accountId}`);
        throwIfRestError(txDelete.error, 'Erro ao excluir transações da conta');
        const subUpdate = await this.supabaseAdmin
          .from('lumen_subscriptions')
          .update({ account_id: null, updated_at: new Date().toISOString() })
          .eq('user_id', userId)
          .eq('account_id', accountId);
        throwIfRestError(subUpdate.error, 'Erro ao desvincular assinaturas');
        const accDelete = await this.supabaseAdmin
          .from('lumen_accounts')
          .delete()
          .eq('id', accountId)
          .eq('user_id', userId);
        throwIfRestError(accDelete.error, 'Erro ao excluir conta');
        return;
      }

      const data = this.getLocalData(userId);
      data.accounts = data.accounts.filter((a) => a.id !== accountId);
      data.transactions = data.transactions.filter(
        (t) => t.accountId !== accountId && t.targetAccountId !== accountId
      );
      data.subscriptions = data.subscriptions.map((s) =>
        s.accountId === accountId ? { ...s, accountId: undefined } : s
      );
      this.saveLocal();

      const rls = await this.getUserRlsClient(userId);
      if (rls) {
        await rls.from('lumen_accounts').delete().eq('id', accountId).eq('user_id', userId);
      }
    }
  };
}
