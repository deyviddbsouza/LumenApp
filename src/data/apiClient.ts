import type {
  Account,
  Budget,
  CreditCard,
  CustomCategory,
  Goal,
  ProfileCustomField,
  Subscription,
  Transaction,
} from '../types/lumen';
import type { LumenState } from './lumenRepository';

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

export const SESSION_EXPIRED_EVENT = 'lumen:session-expired';

const REQUEST_TIMEOUT_MS = 15_000;
// Auth endpoints legitimately answer 401 for wrong credentials / no session;
// those must not trigger the global "session expired" flow (avoids loops).
const AUTH_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/me',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
];

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Lumen-Client': '1',
    ...((options.headers as Record<string, string>) ?? {}),
  };

  if (memoryBearerToken) {
    headers.Authorization = `Bearer ${memoryBearerToken}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers,
      credentials: 'same-origin',
      signal: options.signal ?? controller.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'A requisição demorou demais. Verifique sua conexão e tente de novo.',
        0
      );
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !AUTH_PATHS.some((p) => path.startsWith(p))) {
      // Session expired mid-use: drop the in-memory token and let the App
      // return to the login screen instead of showing stale data forever.
      setAuthToken(null);
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
    }
    throw new ApiError(
      typeof body?.error === 'string'
        ? body.error
        : `Erro na requisição (${res.status})`,
      res.status
    );
  }
  return body as T;
}

export const lumenApi = {
  async register(
    name: string,
    email: string,
    password: string
  ): Promise<{ token: string; user: AuthUser }> {
    const res = await apiRequest<{
      token: string;
      user: AuthUser;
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
  ): Promise<{ token: string; user: AuthUser }> {
    const res = await apiRequest<{
      token: string;
      user: AuthUser;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setAuthToken(res.token);
    return res;
  },

  /** Always resolves with the generic message, account or not. */
  async forgotPassword(email: string): Promise<{ message: string }> {
    return apiRequest<{ ok: boolean; message: string }>(
      '/api/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
  },

  async resetPassword(
    accessToken: string,
    newPassword: string
  ): Promise<void> {
    await apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ accessToken, newPassword }),
    });
    setAuthToken(null);
  },

  /** Restores the session from the httpOnly cookie, if still valid. */
  async me(): Promise<AuthUser | null> {
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/me');
      return res.user;
    } catch {
      return null;
    }
  },

  async logout(): Promise<void> {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
  },

  async updateProfile(
    payload: ProfileUpdatePayload
  ): Promise<{ user: AuthUser }> {
    return apiRequest<{ user: AuthUser }>(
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

  async loadData(): Promise<LumenState> {
    const data = await apiRequest<LumenState>('/api/data');
    // Servidor anterior às categorias personalizadas não manda o campo.
    return { ...data, categories: data.categories ?? [] };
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

  async importTransactions(
    inputs: Array<Omit<Transaction, 'id'>>
  ): Promise<Transaction[]> {
    const res = await apiRequest<{ created: Transaction[] }>(
      '/api/transactions/bulk',
      {
        method: 'POST',
        body: JSON.stringify({ transactions: inputs }),
      }
    );
    return res.created;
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

  /** Desfaz o soft delete: restaura a transação com o mesmo id. */
  async restoreTransaction(id: string): Promise<Transaction> {
    return apiRequest<Transaction>(
      `/api/transactions/${encodeURIComponent(id)}/restore`,
      { method: 'POST' }
    );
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

  /**
   * Retorna o delta realmente aplicado pelo servidor (aporte acima
   * do que falta é limitado ao restante) para o "Desfazer" reverter
   * exatamente esse valor. undefined se a resposta não trouxer.
   */
  async contributeGoal(
    id: string,
    amountCents: number
  ): Promise<number | undefined> {
    const res = await apiRequest<{ ok: boolean; appliedCents?: number }>(
      `/api/goals/${encodeURIComponent(id)}/contribute`,
      {
        method: 'POST',
        body: JSON.stringify({ amountCents }),
      }
    );
    return typeof res?.appliedCents === 'number' ? res.appliedCents : undefined;
  },

  async deleteGoal(id: string): Promise<void> {
    await apiRequest(`/api/goals/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async listCategories(): Promise<CustomCategory[]> {
    const res = await apiRequest<{ categories: CustomCategory[] }>(
      '/api/categories'
    );
    return res.categories ?? [];
  },

  async saveCategory(
    input: Omit<CustomCategory, 'id' | 'createdAt'>,
    existingId?: string
  ): Promise<CustomCategory> {
    if (existingId) {
      return apiRequest<CustomCategory>(
        `/api/categories/${encodeURIComponent(existingId)}`,
        {
          method: 'PUT',
          body: JSON.stringify(input),
        }
      );
    }
    return apiRequest<CustomCategory>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async deleteCategory(id: string): Promise<void> {
    await apiRequest(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
