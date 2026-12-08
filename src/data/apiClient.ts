import type {
  Account,
  Budget,
  CreditCard,
  Goal,
  ProfileCustomField,
  Subscription,
  Transaction,
} from '../types/lumen';
import type { LumenState } from './lumenRepository';

export type DatabaseProvider =
  | 'supabase_postgres'
  | 'supabase_rest'
  | 'supabase_auth_only'
  | 'isolated_local';

export interface SchemaSyncResult {
  provider: DatabaseProvider;
  synced: boolean;
  supabaseAuthConfigured: boolean;
  supabaseAuthSynced: boolean;
  tablesReady: boolean;
  tablesCount: number;
  syncedRecords: number;
  projectHost: string | null;
  syncedAt: string;
}

export interface SchemaStatusResponse {
  provider: DatabaseProvider;
  supabaseConnected: boolean;
  supabaseAuthConfigured: boolean;
  supabaseAuthSynced: boolean;
  hasDbUrlConfigured?: boolean;
  postgresError?: string | null;
  lastAuthError?: string | null;
  tablesReady: boolean;
  projectHost: string | null;
  tablesCount: number;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
  phone?: string;
  city?: string;
  occupation?: string;
  birthDate?: string;
  monthlyIncomeCents?: number | null;
  bio?: string;
  customFields: ProfileCustomField[];
  createdAt: string;
  updatedAt?: string;
}

export interface ProfileUpdatePayload {
  name?: string;
  email?: string;
  avatarColor?: string;
  phone?: string | null;
  city?: string | null;
  occupation?: string | null;
  birthDate?: string | null;
  monthlyIncomeCents?: number | null;
  bio?: string | null;
  customFields?: ProfileCustomField[];
}

// Held strictly in JS memory per security best practices (never persisted in localStorage)
let memoryBearerToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryBearerToken = token;
}

export function getAuthToken(): string | null {
  return memoryBearerToken;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };

  if (memoryBearerToken) {
    headers.Authorization = `Bearer ${memoryBearerToken}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof body?.error === 'string'
        ? body.error
        : `Erro na requisição (${res.status})`
    );
  }
  return body as T;
}

export const lumenApi = {
  async register(
    name: string,
    email: string,
    password: string
  ): Promise<{ token: string; user: AuthUser; databaseProvider?: DatabaseProvider }> {
    const res = await apiRequest<{
      token: string;
      user: AuthUser;
      databaseProvider?: DatabaseProvider;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    setAuthToken(res.token);
    return res;
  },

  async login(
    email: string,
    password: string
  ): Promise<{ token: string; user: AuthUser; databaseProvider?: DatabaseProvider }> {
    const res = await apiRequest<{
      token: string;
      user: AuthUser;
      databaseProvider?: DatabaseProvider;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    return res;
  },

  async updateProfile(
    payload: ProfileUpdatePayload
  ): Promise<{ user: AuthUser; databaseProvider?: DatabaseProvider }> {
    return apiRequest<{ user: AuthUser; databaseProvider?: DatabaseProvider }>(
      '/api/auth/profile',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await apiRequest('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  async deleteAccountProfile(): Promise<void> {
    await apiRequest('/api/auth/profile', {
      method: 'DELETE',
    });
  },

  async linkSupabaseAuth(
    password: string
  ): Promise<{ token: string; user: AuthUser; supabaseAuthSynced: boolean; databaseProvider?: DatabaseProvider }> {
    const res = await apiRequest<{
      token: string;
      user: AuthUser;
      supabaseAuthSynced: boolean;
      databaseProvider?: DatabaseProvider;
    }>('/api/auth/link-supabase', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
    setAuthToken(res.token);
    return res;
  },

  async getSyncStatus(): Promise<SchemaStatusResponse> {
    return apiRequest<SchemaStatusResponse>('/api/schema/status');
  },

  async getSchemaSql(): Promise<{ sql: string }> {
    return apiRequest<{ sql: string }>('/api/schema/sql');
  },

  async syncSchema(): Promise<SchemaSyncResult> {
    return apiRequest<SchemaSyncResult>('/api/schema/sync', {
      method: 'POST',
    });
  },

  async loadData(): Promise<LumenState> {
    return apiRequest<LumenState>('/api/data');
  },

  async clearData(): Promise<void> {
    await apiRequest('/api/data/clear', { method: 'POST' });
  },

  async saveAccount(input: Omit<Account, 'id'>, existingId?: string): Promise<Account> {
    if (existingId) {
      return apiRequest<Account>(`/api/accounts/${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return apiRequest<Account>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async deleteAccount(id: string): Promise<void> {
    await apiRequest(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async saveCard(input: Omit<CreditCard, 'id'>, existingId?: string): Promise<CreditCard> {
    if (existingId) {
      return apiRequest<CreditCard>(`/api/cards/${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return apiRequest<CreditCard>('/api/cards', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async deleteCard(id: string): Promise<void> {
    await apiRequest(`/api/cards/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async payCardInvoice(cardId: string, accountId: string): Promise<void> {
    await apiRequest(`/api/cards/${encodeURIComponent(cardId)}/pay`, {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    });
  },

  async saveTransaction(input: Omit<Transaction, 'id'>, existingId?: string): Promise<Transaction> {
    if (existingId) {
      return apiRequest<Transaction>(`/api/transactions/${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return apiRequest<Transaction>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async toggleTransaction(id: string): Promise<void> {
    await apiRequest(`/api/transactions/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
    });
  },

  async deleteTransaction(id: string): Promise<void> {
    await apiRequest(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async saveSubscription(input: Omit<Subscription, 'id'>, existingId?: string): Promise<Subscription> {
    if (existingId) {
      return apiRequest<Subscription>(`/api/subscriptions/${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return apiRequest<Subscription>('/api/subscriptions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async toggleSubscription(id: string): Promise<void> {
    await apiRequest(`/api/subscriptions/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
    });
  },

  async deleteSubscription(id: string): Promise<void> {
    await apiRequest(`/api/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async saveBudget(input: Omit<Budget, 'id'>, existingId?: string): Promise<Budget> {
    if (existingId) {
      return apiRequest<Budget>(`/api/budgets/${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return apiRequest<Budget>('/api/budgets', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async deleteBudget(id: string): Promise<void> {
    await apiRequest(`/api/budgets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async saveGoal(input: Omit<Goal, 'id'>, existingId?: string): Promise<Goal> {
    if (existingId) {
      return apiRequest<Goal>(`/api/goals/${encodeURIComponent(existingId)}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    }
    return apiRequest<Goal>('/api/goals', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async contributeGoal(id: string, amountCents: number): Promise<void> {
    await apiRequest(`/api/goals/${encodeURIComponent(id)}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amountCents }),
    });
  },

  async deleteGoal(id: string): Promise<void> {
    await apiRequest(`/api/goals/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
