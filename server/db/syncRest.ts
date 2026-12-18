import type { SupabaseClient } from '@supabase/supabase-js';
import { type UserProfile, type UserFinancialData, throwIfRestError } from './shared.ts';
import type { DbConstructor } from './base.ts';
import { sanitizeAvatarColor } from '../../src/utils/avatarColors.ts';

/** Sync: envio dos dados de um usuário via cliente REST/RLS. */
export function withSyncRest<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    async syncUserViaRestClient(
      client: SupabaseClient,
      user: UserProfile,
      data: UserFinancialData,
      passwordHash?: string
    ): Promise<number> {
      const nowIso = new Date().toISOString();
      let synced = 0;

      const { error: userErr } = await client.from('lumen_users').upsert({
        id: user.id,
        name: user.name,
        email: user.email.toLowerCase(),
        ...(passwordHash ? { password_hash: passwordHash } : {}),
        avatar_color: sanitizeAvatarColor(user.avatarColor),
        phone: user.phone ?? null,
        city: user.city ?? null,
        occupation: user.occupation ?? null,
        birth_date: user.birthDate ?? null,
        monthly_income_cents: user.monthlyIncomeCents ?? null,
        bio: user.bio ?? null,
        custom_fields: user.customFields ?? [],
        ...(user.preferences ? { preferences: user.preferences } : {}),
        created_at: user.createdAt,
        updated_at: nowIso,
      });
      if (userErr) {
        return 0;
      }
      synced += 1;

      if (data.accounts.length > 0) {
        const { error: syncErr_lumen_accounts } = await client.from('lumen_accounts').upsert(
          data.accounts.map((a) => ({
            id: a.id,
            user_id: user.id,
            name: a.name,
            institution: a.institution,
            kind: a.kind,
            initial_balance_cents: a.initialBalanceCents,
            yield_label: a.yieldLabel ?? null,
            deleted_at: a.deletedAt ?? null,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_accounts, 'Erro ao sincronizar lumen_accounts');
        synced += data.accounts.length;
      }
      if (data.cards.length > 0) {
        const { error: syncErr_lumen_credit_cards } = await client.from('lumen_credit_cards').upsert(
          data.cards.map((c) => ({
            id: c.id,
            user_id: user.id,
            name: c.name,
            issuer: c.issuer,
            last_four: c.lastFour,
            limit_cents: c.limitCents,
            closing_day: c.closingDay,
            due_day: c.dueDay,
            network: c.network,
            deleted_at: c.deletedAt ?? null,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_credit_cards, 'Erro ao sincronizar lumen_credit_cards');
        synced += data.cards.length;
      }
      if (data.transactions.length > 0) {
        const { error: syncErr_lumen_transactions } = await client.from('lumen_transactions').upsert(
          data.transactions.map((t) => ({
            id: t.id,
            user_id: user.id,
            title: t.title,
            amount_cents: t.amountCents,
            type: t.type,
            category: t.category,
            account_id: t.accountId,
            target_account_id: t.targetAccountId ?? null,
            card_id: t.cardId ?? null,
            date: t.date,
            status: t.status,
            is_recurring: Boolean(t.isRecurring),
            installment_current: t.installmentCurrent ?? null,
            installment_total: t.installmentTotal ?? null,
            installment_group_id: t.installmentGroupId ?? null,
            recurrence_source_id: t.recurrenceSourceId ?? null,
            recurrence_occurrence_date: t.recurrenceOccurrenceDate ?? null,
            split_group_id: t.splitGroupId ?? null,
            reconciled_at: t.reconciledAt ?? null,
            is_balance_adjustment: Boolean(t.isBalanceAdjustment),
            notes: t.notes ?? null,
            external_id:
              t.externalId ??
              t.notes?.match(/FITID:([^\s·]+)/)?.[1]?.slice(0, 255) ??
              null,
            // Propaga o soft delete: sem isto o sync ressuscitaria o
            // lançamento excluído no Supabase.
            deleted_at: t.deletedAt ?? null,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_transactions, 'Erro ao sincronizar lumen_transactions');
        synced += data.transactions.length;
      }
      if (data.subscriptions.length > 0) {
        const { error: syncErr_lumen_subscriptions } = await client.from('lumen_subscriptions').upsert(
          data.subscriptions.map((s) => ({
            id: s.id,
            user_id: user.id,
            name: s.name,
            category: s.category,
            amount_cents: s.amountCents,
            billing_cycle: s.billingCycle,
            next_billing_date: s.nextBillingDate,
            billing_day: s.billingDay ?? null,
            card_id: s.cardId ?? null,
            account_id: s.accountId ?? null,
            status: s.status,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_subscriptions, 'Erro ao sincronizar lumen_subscriptions');
        synced += data.subscriptions.length;
      }
      if (data.budgets.length > 0) {
        const { error: syncErr_lumen_budgets } = await client.from('lumen_budgets').upsert(
          data.budgets.map((b) => ({
            id: b.id,
            user_id: user.id,
            category: b.category,
            limit_cents: b.limitCents,
            month: b.month ?? null,
            rollover: Boolean(b.rollover),
            kind: b.kind ?? 'category',
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_budgets, 'Erro ao sincronizar lumen_budgets');
        synced += data.budgets.length;
      }
      if ((data.categories ?? []).length > 0) {
        const { error: syncErr_lumen_categories } = await client
          .from('lumen_categories')
          .upsert(
            data.categories.map((c) => ({
              id: c.id,
              user_id: user.id,
              name: c.name,
              kind: c.kind,
              icon: c.icon,
              updated_at: nowIso,
            }))
          );
        throwIfRestError(
          syncErr_lumen_categories,
          'Erro ao sincronizar lumen_categories'
        );
        synced += data.categories.length;
      }
      if (data.goals.length > 0) {
        const { error: syncErr_lumen_goals } = await client.from('lumen_goals').upsert(
          data.goals.map((g) => ({
            id: g.id,
            user_id: user.id,
            title: g.title,
            target_cents: g.targetCents,
            current_cents: g.currentCents,
            monthly_target_cents: g.monthlyTargetCents,
            target_date: g.targetDate,
            linked_account_id: g.linkedAccountId ?? null,
            linked_baseline_cents: g.linkedBaselineCents ?? null,
            updated_at: nowIso,
          }))
        );
        throwIfRestError(syncErr_lumen_goals, 'Erro ao sincronizar lumen_goals');
        synced += data.goals.length;
      }

      if ((data.goalContributions ?? []).length > 0) {
        const { error: syncErr_contrib } = await client
          .from('lumen_goal_contributions')
          .upsert(
            data.goalContributions.map((c) => ({
              id: c.id,
              user_id: user.id,
              goal_id: c.goalId,
              amount_cents: c.amountCents,
              date: c.date,
              account_id: c.accountId ?? null,
              transaction_id: c.transactionId ?? null,
              record_only: c.recordOnly,
              reversed_at: c.reversedAt ?? null,
              updated_at: nowIso,
            }))
          );
        // Migração 014 pendente: histórico não sincroniza ainda.
        if (
          syncErr_contrib &&
          syncErr_contrib.code !== 'PGRST205' &&
          syncErr_contrib.code !== '42P01'
        ) {
          throwIfRestError(syncErr_contrib, 'Erro ao sincronizar aportes');
        }
        synced += data.goalContributions.length;
      }

      return synced;
    }
  };
}
