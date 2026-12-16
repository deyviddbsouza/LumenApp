import { ensureSupabaseSchema } from '../schema.ts';
import { type SyncResult, UUID_REGEX } from './shared.ts';
import type { DbConstructor } from './base.ts';

/** Sync: bootstrap/schema e orquestração da sincronização. */
export function withSyncSchema<TBase extends DbConstructor>(Base: TBase) {
  return class extends Base {
    async migrateLocalStoreToSupabase(): Promise<number> {
      if (!this.isSupabaseActive()) return 0;
      return this.upsertLocalRecordsIntoSupabase();
    }

    async syncUserWithRlsIfAvailable(userId: string): Promise<number> {
      if (this.isPostgresActive()) return 0;
      const rlsClient = await this.getUserRlsClient(userId);
      if (!rlsClient) return 0;
      const user = await this.findUserById(userId);
      if (!user) return 0;
      // Raw (inclui soft-deleted) para o sync propagar deleted_at em vez
      // de deixar a cópia do Supabase visível de novo.
      const data = this.getLocalData(userId);
      return this.syncUserViaRestClient(rlsClient, user, data);
    }

    async syncSchema(userId?: string): Promise<SyncResult> {
      if (!this.isSupabaseActive()) {
        await this.init();
      }

      if (this.pool) {
        await ensureSupabaseSchema(this.pool);
        this.pgReady = true;
      }

      const tablesReady = await this.checkSupabaseTablesReady(userId);
      let syncedRecords = 0;
      let supabaseAuthSynced = false;

      if (this.isSupabaseActive() || tablesReady) {
        syncedRecords = await this.upsertLocalRecordsIntoSupabase(
          userId ? [userId] : undefined
        );
      }

      if (userId) {
        const user = await this.findUserById(userId);
        if (user) {
          if (tablesReady && !this.isSupabaseActive()) {
            const rlsSynced = await this.syncUserWithRlsIfAvailable(userId);
            syncedRecords = Math.max(syncedRecords, rlsSynced);
          }
          if (this.isSupabaseActive()) {
            const data = await this.getUserData(userId);
            syncedRecords = Math.max(
              syncedRecords,
              1 +
                data.accounts.length +
                data.cards.length +
                data.transactions.length +
                data.subscriptions.length +
                data.budgets.length +
                data.goals.length +
                (data.categories?.length ?? 0)
            );
          }
          supabaseAuthSynced =
            UUID_REGEX.test(user.id) &&
            ((await this.syncAuthProfileForUser(user)) ||
              this.hasUserSupabaseSession(user.id) ||
              this.isSupabaseAuthConfigured());
        }
      }

      return {
        provider: this.getProvider(),
        synced: true,
        supabaseAuthConfigured: this.isSupabaseAuthConfigured(),
        supabaseAuthSynced,
        tablesReady,
        tablesCount: 8,
        syncedRecords,
        projectHost: this.getProjectHost(),
        syncedAt: new Date().toISOString(),
      };
    }
  };
}
