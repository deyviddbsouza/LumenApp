import type { Pool } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CustomCategory, Transaction } from '../../src/types/lumen.ts';
import type {
  DatabaseProvider,
  LocalDatabaseFile,
  SyncResult,
  UserFinancialData,
  UserProfile,
} from './shared.ts';

/**
 * Estado compartilhado da camada de banco, em instância única.
 * Os repositórios (mixins em server/db/*.ts) estendem esta base e
 * enxergam os mesmos campos. A interface mesclada abaixo declara os
 * métodos de outros módulos chamados via `this.` — a implementação
 * vem do mixin dono, sem duplicar lógica entre REST e Postgres.
 */
export class DbBase {
  protected pool: Pool | null = null;
  protected pgReady = false;
  protected lastPgError: string | null = null;
  protected lastAuthError: string | null = null;
  protected supabaseAdmin: SupabaseClient | null = null;
  protected supabaseRestReady = false;
  protected localCache: LocalDatabaseFile | null = null;
  protected sessionVersions = new Map<string, number>();
  /** Último purge de soft-deleted por usuário (oportunista, sem cron). */
  protected lastPurgeByUser = new Map<string, number>();
}

export interface DbBase {
  // connection.ts
  init(): Promise<void>;
  isPostgresActive(): boolean;
  isSupabaseRestActive(): boolean;
  isSupabaseAuthConfigured(): boolean;
  isSupabaseActive(): boolean;
  isStorageUnavailableInProduction(): boolean;
  getProvider(): DatabaseProvider;
  getProjectHost(): string | null;
  setUserSupabaseSession(userId: string, accessToken: string, refreshToken: string): Promise<void>;
  persistUserSupabaseSession(userId: string): Promise<void>;
  clearUserSupabaseSession(userId: string): Promise<void>;
  hasUserSupabaseSession(userId: string): boolean;
  getUserSupabaseSession(userId: string): Promise<{ accessToken: string; refreshToken: string } | null>;
  checkSupabaseTablesReady(userId?: string): Promise<boolean>;
  getUserRlsClient(userId: string): Promise<SupabaseClient | null>;
  // sync.ts
  syncUserWithRlsIfAvailable(userId: string): Promise<number>;
  migrateLocalStoreToSupabase(): Promise<number>;
  syncSchema(userId?: string): Promise<SyncResult>;
  syncAuthProfileForUser(
    profile: UserProfile,
    plainPassword?: string
  ): Promise<boolean>;
  deleteAuthAdminUser(userId: string): Promise<void>;
  readLocalFileIfExists(): LocalDatabaseFile | null;
  syncUserViaRestClient(
    client: SupabaseClient,
    user: UserProfile,
    data: UserFinancialData,
    passwordHash?: string
  ): Promise<number>;
  upsertLocalRecordsIntoSupabase(userIds?: string[]): Promise<number>;
  // localStore.ts
  loadLocal(): LocalDatabaseFile;
  saveLocal(): void;
  getLocalData(userId: string): UserFinancialData;
  // chamadas cruzadas entre repositórios
  findUserById(userId: string): Promise<UserProfile | null>;
  findUserSessionState(
    userId: string
  ): Promise<{ user: UserProfile; sessionVersion: number } | null>;
  getSessionVersion(userId: string): Promise<number>;
  getUserData(userId: string): Promise<UserFinancialData>;
  getUserDataVersion(
    userId: string
  ): Promise<{ version: string; generationDue: boolean } | null>;
  purgeExpiredDeletedTransactions(userId: string): Promise<number>;
  listCategories(userId: string): Promise<CustomCategory[]>;
  // transactionsCrud/Bulk/Delete (chamadas do grupo de parcelas)
  upsertTransaction(
    userId: string,
    tx: Transaction,
    isEdit: boolean
  ): Promise<Transaction>;
  insertTransactionsBulk(
    userId: string,
    txs: Transaction[]
  ): Promise<{ created: Transaction[]; skipped: number }>;
  deleteTransaction(userId: string, txId: string): Promise<void>;
  restoreTransaction(userId: string, txId: string): Promise<Transaction>;
  // recurringOccurrences.ts (geração de assinaturas/recorrentes)
  generateDueOccurrences(
    userId: string,
    data: UserFinancialData,
    todayISO?: string
  ): Promise<{ count: number; capped: boolean; skippedBacklog: number; attempted: boolean }>;
}

export type DbConstructor<T = DbBase> = new (...args: any[]) => T;
