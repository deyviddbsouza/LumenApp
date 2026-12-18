import type { Account } from '../../src/types/lumen.ts';
import crypto from 'crypto';
import type { Transaction } from '../../src/types/lumen.ts';
import { DbHttpError, throwIfRestError, assertSafeId, isMissingColumnError, cascadeDeletedAt } from './shared.ts';
import { isValidBalanceAdjustmentDate } from '../../src/utils/balanceAdjustment.ts';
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
             WHERE id = $6 AND user_id = $7 AND deleted_at IS NULL`,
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
          // Só visível: editar excluída é 404 (fallback pré-015 sem a coluna).
          let attempt = await this.supabaseAdmin
            .from('lumen_accounts')
            .update(payload)
            .eq('id', account.id)
            .eq('user_id', userId)
            .is('deleted_at', null)
            .select('id');
          if (attempt.error && isMissingColumnError(attempt.error)) {
            attempt = await this.supabaseAdmin
              .from('lumen_accounts')
              .update(payload)
              .eq('id', account.id)
              .eq('user_id', userId)
              .select('id');
          }
          const { data, error } = attempt;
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
        if (!data.accounts.some((a) => a.id === account.id && !a.deletedAt)) {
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

    /**
     * Excluir conta = soft delete em cascata: marca a conta e os
     * lançamentos vinculados (origem ou destino de transferência)
     * com o MESMO deleted_at. Desfazer (restoreAccount) restaura
     * conta + exatamente esses lançamentos, mesmos ids; lançamento
     * já excluído antes continua excluído. Assinaturas vinculadas
     * NÃO são desvinculadas: o vínculo volta no Desfazer e a
     * geração de ocorrências pausa enquanto a conta estiver
     * excluída (sem lançamento órfão). Purge definitivo após 30
     * dias (purgeExpiredDeletedTransactions). Pré-migração 015
     * (sem a coluna), cai para a exclusão dura antiga.
     *
     * Ordem pensada para o retry curar: a conta é marcada PRIMEIRO
     * e o timestamp dela é a identidade da cascata. Se a marcação
     * dos lançamentos falhar no meio (REST sem transação), repetir
     * a exclusão encontra a conta já excluída, reusa o MESMO
     * deleted_at e marca os lançamentos que faltaram — o Desfazer
     * continua restaurando exatamente o conjunto inteiro.
     */
    async deleteAccount(userId: string, accountId: string): Promise<void> {
      assertSafeId(accountId, 'Conta');
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const existing = await client.query(
            `SELECT deleted_at FROM public.lumen_accounts
             WHERE id = $1 AND user_id = $2 FOR UPDATE`,
            [accountId, userId]
          );
          if (existing.rows.length > 0) {
            let cascadeAt = existing.rows[0].deleted_at as
              | string
              | Date
              | null;
            if (!cascadeAt) {
              const maxDeleted = await client.query(
                `SELECT MAX(deleted_at) AS max_deleted
                 FROM public.lumen_transactions
                 WHERE user_id = $1 AND (account_id = $2 OR target_account_id = $2)`,
                [userId, accountId]
              );
              cascadeAt = cascadeDeletedAt(
                maxDeleted.rows[0]?.max_deleted as string | Date | null
              );
              await client.query(
                `UPDATE public.lumen_accounts SET deleted_at = $3, updated_at = NOW()
                 WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
                [accountId, userId, cascadeAt]
              );
            }
            // Roda também quando a conta já estava excluída: é o
            // que torna o retry curativo para cascata parcial.
            await client.query(
              `UPDATE public.lumen_transactions SET deleted_at = $3, updated_at = NOW()
               WHERE user_id = $1 AND (account_id = $2 OR target_account_id = $2)
                 AND deleted_at IS NULL`,
              [userId, accountId, cascadeAt]
            );
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          if (!isMissingColumnError(err)) throw err;
          // Migração 015 pendente: exclusão dura, como antes.
          await this.hardDeleteAccount(userId, accountId);
        } finally {
          client.release();
        }
        return;
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const cascadeTransactions = async (cascadeAt: string) => {
          const tx = await admin
            .from('lumen_transactions')
            .update({ deleted_at: cascadeAt, updated_at: cascadeAt })
            .eq('user_id', userId)
            .or(`account_id.eq.${accountId},target_account_id.eq.${accountId}`)
            .is('deleted_at', null);
          throwIfRestError(tx.error, 'Erro ao excluir lançamentos da conta');
        };
        const existing = await admin
          .from('lumen_accounts')
          .select('id, deleted_at')
          .eq('id', accountId)
          .eq('user_id', userId)
          .limit(1);
        if (existing.error && isMissingColumnError(existing.error)) {
          await this.hardDeleteAccount(userId, accountId);
          return;
        }
        throwIfRestError(existing.error, 'Erro ao excluir conta');
        const existingRow = (existing.data ?? [])[0] as
          | Record<string, unknown>
          | undefined;
        if (!existingRow) return;
        if (existingRow.deleted_at) {
          // Retry curativo: conta já excluída numa tentativa que
          // falhou no meio — completa a cascata com o MESMO
          // timestamp, para o Desfazer restaurar tudo junto.
          await cascadeTransactions(String(existingRow.deleted_at));
          return;
        }
        const maxDeleted = await admin
          .from('lumen_transactions')
          .select('deleted_at')
          .eq('user_id', userId)
          .or(`account_id.eq.${accountId},target_account_id.eq.${accountId}`)
          .not('deleted_at', 'is', null)
          .order('deleted_at', { ascending: false })
          .limit(1);
        if (maxDeleted.error && isMissingColumnError(maxDeleted.error)) {
          await this.hardDeleteAccount(userId, accountId);
          return;
        }
        throwIfRestError(maxDeleted.error, 'Erro ao excluir conta');
        const nowIso = cascadeDeletedAt(
          (maxDeleted.data?.[0]?.deleted_at as string | undefined) ?? null
        );
        const acc = await admin
          .from('lumen_accounts')
          .update({ deleted_at: nowIso, updated_at: nowIso })
          .eq('id', accountId)
          .eq('user_id', userId)
          .is('deleted_at', null)
          .select('id, deleted_at');
        if (acc.error && isMissingColumnError(acc.error)) {
          await this.hardDeleteAccount(userId, accountId);
          return;
        }
        throwIfRestError(acc.error, 'Erro ao excluir conta');
        if (acc.data && acc.data.length > 0) {
          await cascadeTransactions(nowIso);
        } else {
          // Outra requisição excluiu primeiro: completa a cascata
          // dela com o timestamp que ela gravou.
          const again = await admin
            .from('lumen_accounts')
            .select('deleted_at')
            .eq('id', accountId)
            .eq('user_id', userId)
            .limit(1);
          throwIfRestError(again.error, 'Erro ao excluir conta');
          const deletedAt = (again.data ?? [])[0]?.deleted_at;
          if (deletedAt) await cascadeTransactions(String(deletedAt));
        }
        return;
      }

      const data = this.getLocalData(userId);
      const account = data.accounts.find((a) => a.id === accountId);
      if (account) {
        // Já excluída: reusa o timestamp e completa a cascata
        // (retry curativo, igual ao REST).
        const nowIso =
          account.deletedAt ??
          cascadeDeletedAt(
            data.transactions
              .filter(
                (tx) =>
                  tx.deletedAt &&
                  (tx.accountId === accountId ||
                    tx.targetAccountId === accountId)
              )
              .map((tx) => tx.deletedAt as string)
              .sort()
              .at(-1) ?? null
          );
        account.deletedAt = nowIso;
        for (const tx of data.transactions) {
          if (
            !tx.deletedAt &&
            (tx.accountId === accountId || tx.targetAccountId === accountId)
          ) {
            tx.deletedAt = nowIso;
          }
        }
        this.saveLocal();
        await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      }
    }

    /** Exclusão dura (fallback pré-015 e purge usa SQL próprio). */
    private async hardDeleteAccount(
      userId: string,
      accountId: string
    ): Promise<void> {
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
      }
    }

    /**
     * Desfaz a exclusão: limpa o deleted_at da conta e dos
     * lançamentos excluídos na mesma cascata (deleted_at idêntico),
     * mesmos ids. Idempotente se já visível; 404 se não existe
     * (ou já foi purgada).
     */
    async restoreAccount(userId: string, accountId: string): Promise<Account> {
      assertSafeId(accountId, 'Conta');
      if (this.isPostgresActive() && this.pool) {
        const client = await this.pool.connect();
        try {
          await client.query('BEGIN');
          const res = await client.query(
            `SELECT id, name, institution, kind, initial_balance_cents, yield_label, deleted_at
             FROM public.lumen_accounts WHERE id = $1 AND user_id = $2`,
            [accountId, userId]
          );
          const row = res.rows[0];
          if (!row) throw new DbHttpError(404, 'Conta não encontrada.');
          if (row.deleted_at) {
            await client.query(
              `UPDATE public.lumen_transactions SET deleted_at = NULL, updated_at = NOW()
               WHERE user_id = $1 AND deleted_at = $2
                 AND (account_id = $3 OR target_account_id = $3)`,
              [userId, row.deleted_at, accountId]
            );
            await client.query(
              `UPDATE public.lumen_accounts SET deleted_at = NULL, updated_at = NOW()
               WHERE id = $1 AND user_id = $2`,
              [accountId, userId]
            );
          }
          await client.query('COMMIT');
          return {
            id: String(row.id),
            name: String(row.name),
            institution: String(row.institution),
            kind: row.kind,
            initialBalanceCents: Number(row.initial_balance_cents),
            yieldLabel: row.yield_label ? String(row.yield_label) : undefined,
          };
        } catch (err) {
          await client.query('ROLLBACK');
          if (isMissingColumnError(err)) {
            throw new DbHttpError(404, 'Conta não encontrada.');
          }
          throw err;
        } finally {
          client.release();
        }
      }

      if (this.isSupabaseRestActive() && this.supabaseAdmin) {
        const admin = this.supabaseAdmin;
        const { data, error } = await admin
          .from('lumen_accounts')
          .select('id, name, institution, kind, initial_balance_cents, yield_label, deleted_at')
          .eq('id', accountId)
          .eq('user_id', userId)
          .limit(1);
        if (error && isMissingColumnError(error)) {
          throw new DbHttpError(404, 'Conta não encontrada.');
        }
        throwIfRestError(error, 'Erro ao restaurar conta');
        const row = (data ?? [])[0] as Record<string, unknown> | undefined;
        if (!row) throw new DbHttpError(404, 'Conta não encontrada.');
        if (row.deleted_at) {
          const tx = await admin
            .from('lumen_transactions')
            .update({ deleted_at: null, updated_at: new Date().toISOString() })
            .eq('user_id', userId)
            .eq('deleted_at', String(row.deleted_at))
            .or(`account_id.eq.${accountId},target_account_id.eq.${accountId}`);
          throwIfRestError(tx.error, 'Erro ao restaurar lançamentos da conta');
          const acc = await admin
            .from('lumen_accounts')
            .update({ deleted_at: null, updated_at: new Date().toISOString() })
            .eq('id', accountId)
            .eq('user_id', userId);
          throwIfRestError(acc.error, 'Erro ao restaurar conta');
        }
        return {
          id: String(row.id),
          name: String(row.name),
          institution: String(row.institution),
          kind: row.kind as Account['kind'],
          initialBalanceCents: Number(row.initial_balance_cents),
          yieldLabel: row.yield_label ? String(row.yield_label) : undefined,
        };
      }

      const data = this.getLocalData(userId);
      const account = data.accounts.find((a) => a.id === accountId);
      if (!account) throw new DbHttpError(404, 'Conta não encontrada.');
      if (account.deletedAt) {
        const cascadeAt = account.deletedAt;
        delete account.deletedAt;
        for (const tx of data.transactions) {
          if (
            tx.deletedAt === cascadeAt &&
            (tx.accountId === accountId || tx.targetAccountId === accountId)
          ) {
            delete tx.deletedAt;
          }
        }
        this.saveLocal();
        await this.syncUserWithRlsIfAvailable(userId).catch(() => {});
      }
      const { deletedAt: _deletedAt, ...visible } = account;
      return visible;
    }

    /**
     * Ajuste de saldo como lançamento datado: cria "Ajuste de saldo"
     * (receita/despesa paga, conferida com o extrato) pela diferença
     * até o alvo — initialBalanceCents e histórico intactos. Delta
     * zero não cria nada. O lançamento é editável/excluível como
     * qualquer outro e fica fora dos totais de receita/despesa.
     */
    async adjustAccountBalance(
      userId: string,
      accountId: string,
      targetBalanceCents: number,
      dateISO: string
    ): Promise<{ transaction: Transaction | null; balanceCents: number }> {
      assertSafeId(accountId, 'Conta');
      if (!isValidBalanceAdjustmentDate(dateISO)) {
        throw new DbHttpError(400, 'Data do ajuste de saldo inválida.');
      }
      const data = await this.getUserData(userId);
      const account = data.accounts.find((a) => a.id === accountId);
      if (!account) throw new DbHttpError(404, 'Conta não encontrada.');
      let balanceCents = account.initialBalanceCents;
      for (const tx of data.transactions) {
        if (tx.status !== 'paid') continue;
        if (tx.type === 'transfer') {
          if (tx.accountId === accountId) balanceCents -= tx.amountCents;
          if (tx.targetAccountId === accountId) balanceCents += tx.amountCents;
        } else if (!tx.cardId && tx.accountId === accountId) {
          balanceCents += tx.type === 'income' ? tx.amountCents : -tx.amountCents;
        }
      }
      const deltaCents = targetBalanceCents - balanceCents;
      if (deltaCents === 0) return { transaction: null, balanceCents };
      const transaction: Transaction = {
        id: `tx_adj_${crypto.randomUUID()}`,
        title: 'Ajuste de saldo',
        amountCents: Math.abs(deltaCents),
        type: deltaCents > 0 ? 'income' : 'expense',
        category: 'Ajuste de saldo',
        accountId,
        date: dateISO,
        status: 'paid',
        isRecurring: false,
        reconciledAt: new Date().toISOString(),
        isBalanceAdjustment: true,
        notes: 'Ajuste para o saldo conferir com o banco.',
      };
      const saved = await this.upsertTransaction(userId, transaction, false);
      return { transaction: saved, balanceCents: targetBalanceCents };
    }
  };
}
