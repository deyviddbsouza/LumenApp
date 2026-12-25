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
import type {
  InstallmentAmountMode,
  InstallmentScope,
} from '../utils/installments';

/** Entrada de salvamento: lançamento + instruções de parcela/escopo. */
export type SaveTransactionInput = Omit<Transaction, 'id'> & {
  installmentAmountMode?: InstallmentAmountMode;
  installmentScope?: InstallmentScope;
  /** Partes da divisão em categorias (somando amountCents). */
  splits?: Array<{ category: string; amountCents: number }>;
};

/** Resposta normalizada: linha tocada + grupo afetado, se houver. */
export interface SavedTransactionResult {
  transaction: Transaction;
  installments?: Transaction[];
}
import type {
  UserPreferences,
  UserPreferencesPatch,
} from '../utils/preferences';
import { getTodayISO } from '../utils/formatters';
import {
  notifyNetworkReachable,
  notifyNetworkUnreachable,
} from '../utils/connection';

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
  /** Tema, lembretes e privacidade na conta; null/ausente = ainda não sincronizou. */
  preferences?: UserPreferences | null;
  createdAt: string;
  updatedAt?: string;
}

export interface ProfileUpdatePayload {
  name?: string;
  email?: string;
  /** Reautenticação: obrigatória no servidor só quando o e-mail muda. */
  currentPassword?: string;
  avatarColor?: string;
  phone?: string | null;
  city?: string | null;
  occupation?: string | null;
  birthDate?: string | null;
  monthlyIncomeCents?: number | null;
  bio?: string | null;
  customFields?: ProfileCustomField[];
}

/*
 * Autenticação cookie-only: a sessão vive só no cookie httpOnly
 * emitido pelo servidor. Nenhum token é devolvido no JSON, guardado
 * em memória JS ou enviado em Authorization — um XSS não encontra
 * credencial reutilizável para exfiltrar. As requisições usam
 * credentials: 'same-origin' + header CSRF (X-Lumen-Client).
 */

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

/** ETag da última carga de /api/data (sync incremental). */
let dataETag: string | null = null;

/** Logout/troca de conta: o próximo usuário nunca herda o ETag. */
export function clearDataETag(): void {
  dataETag = null;
}

export class ApiError extends Error {
  status: number;
  /**
   * true só quando a chamada nem chegou ao servidor (offline, DNS,
   * servidor inalcançável). Resposta do servidor — mesmo erro 500 —
   * e timeout não são falha de rede: a tela usa isso para trocar o
   * erro genérico pela mensagem específica de sem conexão.
   */
  network: boolean;
  constructor(message: string, status: number, network = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.network = network;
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
    // Rede fora do ar / DNS / offline: nunca vaza o TypeError cru
    // ("Failed to fetch") pra tela — mensagem clara em pt-BR. O
    // aviso acende o indicador de sem conexão mesmo quando o
    // aparelho se considera online (Wi-Fi sem internet).
    notifyNetworkUnreachable();
    throw new ApiError(
      'Sem conexão com o servidor. Verifique sua internet e tente de novo.',
      0,
      true
    );
  } finally {
    clearTimeout(timeoutId);
  }

  // Qualquer resposta prova que o servidor está alcançável de novo.
  notifyNetworkReachable();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !AUTH_PATHS.some((p) => path.startsWith(p))) {
      // Session expired mid-use: let the App return to the login
      // screen instead of showing stale data forever.
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
    }
    throw new ApiError(
      typeof body?.error === 'string'
        ? body.error
        : res.status >= 500
          ? 'O servidor teve um problema agora. Tente de novo em instantes.'
          : 'Não foi possível concluir. Tente de novo.',
      res.status
    );
  }
  return body as T;
}

export const lumenApi = {
  async register(
    name: string,
    email: string,
    password: string,
    acceptedTerms: boolean
  ): Promise<{ message: string }> {
    // Resposta genérica idêntica para e-mail novo ou já cadastrado
    // (anti-enumeração), sem sessão automática: a entrada é pelo
    // login com a senha recém-cadastrada. O aceite de
    // Termos/Privacidade vai junto e o servidor exige true.
    return apiRequest<{ ok: boolean; message: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, acceptedTerms }),
    });
  },

  async login(
    email: string,
    password: string,
    rememberMe = true
  ): Promise<{ user: AuthUser }> {
    // "Manter conectado": true = sessão de 30 dias com renovação
    // deslizante; false = 12 horas. O prazo vai assinado no
    // cookie pelo servidor — o cliente só escolhe o tipo.
    return apiRequest<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, rememberMe }),
    });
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

  /**
   * Salva tema/lembretes na conta (patch parcial, merge no servidor).
   * Devolve as preferências completas já mescladas.
   */
  async updatePreferences(
    patch: UserPreferencesPatch
  ): Promise<{ preferences: UserPreferences }> {
    return apiRequest<{ preferences: UserPreferences }>(
      '/api/auth/preferences',
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await apiRequest('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  /** Excluir a conta exige reautenticação com a senha atual. */
  async deleteAccountProfile(currentPassword: string): Promise<void> {
    await apiRequest('/api/auth/profile', {
      method: 'DELETE',
      body: JSON.stringify({ currentPassword }),
    });
  },

  /**
   * Sair de todos os aparelhos (inclusive este): o servidor revoga
   * todas as sessões e limpa o cookie. Exige a senha atual.
   */
  async logoutAll(currentPassword: string): Promise<void> {
    await apiRequest('/api/auth/logout-all', {
      method: 'POST',
      body: JSON.stringify({ currentPassword }),
    });
  },

  /**
   * Baixa o JSON completo da conta (estilo LGPD) de
   * GET /api/data/export. Não usa apiRequest porque a resposta é um
   * arquivo (blob + Content-Disposition), não JSON de tela.
   */
  async exportData(): Promise<{ blob: Blob; filename: string }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60_000);
    let res: Response;
    try {
      res = await fetch('/api/data/export', {
        headers: { 'X-Lumen-Client': '1' },
        credentials: 'same-origin',
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiError(
          'A exportação demorou demais. Verifique sua conexão e tente de novo.',
          0
        );
      }
      notifyNetworkUnreachable();
      throw new ApiError(
        'Sem conexão com o servidor. Verifique sua internet e tente de novo.',
        0,
        true
      );
    } finally {
      clearTimeout(timeoutId);
    }
    notifyNetworkReachable();
    if (!res.ok) {
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
      }
      const body = (await res.json().catch(() => ({}))) as {
        error?: unknown;
      };
      throw new ApiError(
        typeof body.error === 'string'
          ? body.error
          : 'Não foi possível exportar seus dados. Tente de novo.',
        res.status
      );
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^";]+)"?/.exec(disposition);
    return {
      blob: await res.blob(),
      filename: match?.[1] ?? 'lumen-dados.json',
    };
  },

  /**
   * Carga completa ou 304: guarda o ETag da última carga e manda
   * If-None-Match no sync de 10s. Retorna null quando o servidor
   * confirma que nada mudou (o estado atual continua valendo, sem
   * baixar o histórico nem re-renderizar). Exportação não passa
   * por aqui — sempre baixa tudo.
   */
  async loadData(): Promise<LumenState | null> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch('/api/data', {
        headers: {
          'Content-Type': 'application/json',
          'X-Lumen-Client': '1',
          ...(dataETag ? { 'If-None-Match': `"${dataETag}"` } : {}),
        },
        credentials: 'same-origin',
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new ApiError(
          'A requisição demorou demais. Verifique sua conexão e tente de novo.',
          0
        );
      }
      notifyNetworkUnreachable();
      throw new ApiError(
        'Sem conexão com o servidor. Verifique sua internet e tente de novo.',
        0,
        true
      );
    } finally {
      clearTimeout(timeoutId);
    }
    notifyNetworkReachable();
    if (res.status === 304) return null;
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        dataETag = null;
        window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
      }
      throw new ApiError(
        typeof body?.error === 'string'
          ? body.error
          : res.status >= 500
            ? 'O servidor teve um problema agora. Tente de novo em instantes.'
            : 'Não foi possível concluir. Tente de novo.',
        res.status
      );
    }
    const etag = res.headers.get('ETag');
    dataETag = etag ? etag.replace(/^W\//, '').replace(/"/g, '').trim() : null;
    const data = body as LumenState;
    // Servidor anterior às categorias personalizadas não manda o campo.
    return { ...data, categories: data.categories ?? [], goalContributions: data.goalContributions ?? [] };
  },

  /** Limpar os dados também exige reautenticação com a senha atual. */
  async clearData(currentPassword: string): Promise<void> {
    await apiRequest('/api/data/clear', {
      method: 'POST',
      body: JSON.stringify({ currentPassword }),
    });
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

  /** Desfaz a exclusão da conta (soft delete em cascata, mesmos ids). */
  async restoreAccount(id: string): Promise<Account> {
    return apiRequest<Account>(
      `/api/accounts/${encodeURIComponent(id)}/restore`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  /** Ajuste de saldo como lançamento datado (servidor calcula a diferença). */
  async adjustAccountBalance(
    id: string,
    targetBalanceCents: number
  ): Promise<{ transaction: Transaction | null; balanceCents: number }> {
    return apiRequest(
      `/api/accounts/${encodeURIComponent(id)}/adjust-balance`,
      {
        method: 'POST',
        body: JSON.stringify({ targetBalanceCents, today: getTodayISO() }),
      }
    );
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

  /** Desfaz a exclusão do cartão (soft delete em cascata, mesmos ids). */
  async restoreCard(id: string): Promise<CreditCard> {
    return apiRequest<CreditCard>(
      `/api/cards/${encodeURIComponent(id)}/restore`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },

  async payCardInvoice(cardId: string, accountId: string): Promise<void> {
    await apiRequest(`/api/cards/${encodeURIComponent(cardId)}/pay`, {
      method: 'POST',
      // Dia civil do aparelho: o servidor cobra o mesmo conjunto
      // que a tela exibiu (limitado a ±1 dia lá).
      body: JSON.stringify({ accountId, today: getTodayISO() }),
    });
  },

  async saveTransaction(
    input: SaveTransactionInput,
    existingId?: string
  ): Promise<SavedTransactionResult> {
    const res = existingId
      ? await apiRequest<Transaction | SavedTransactionResult>(
          `/api/transactions/${encodeURIComponent(existingId)}`,
          { method: 'PUT', body: JSON.stringify(input) }
        )
      : await apiRequest<Transaction | SavedTransactionResult>(
          '/api/transactions',
          { method: 'POST', body: JSON.stringify(input) }
        );
    return 'transaction' in res ? res : { transaction: res };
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

  async bulkTransactionAction(
    ids: string[],
    action: 'delete' | 'recategorize' | 'paid' | 'pending',
    category?: string
  ): Promise<{ affectedIds: string[]; transactions: Transaction[] }> {
    return apiRequest('/api/transactions/bulk-action', {
      method: 'POST',
      body: JSON.stringify({ ids, action, category }),
    });
  },

  /** Marca/desmarca "conferido com o extrato" (grupo dividido inteiro). */
  async setTransactionReconciled(
    id: string,
    reconciled: boolean
  ): Promise<Transaction[]> {
    const res = await apiRequest<{ transactions: Transaction[] }>(
      `/api/transactions/${encodeURIComponent(id)}/reconciled`,
      { method: 'PATCH', body: JSON.stringify({ reconciled }) }
    );
    return res.transactions;
  },

  async toggleTransaction(id: string): Promise<void> {
    await apiRequest(`/api/transactions/${encodeURIComponent(id)}/toggle`, {
      method: 'PATCH',
    });
  },

  async deleteTransaction(
    id: string,
    scope: InstallmentScope = 'single'
  ): Promise<string[]> {
    const res = await apiRequest<{ ok: boolean; deletedIds?: string[] }>(
      `/api/transactions/${encodeURIComponent(id)}?scope=${scope}`,
      { method: 'DELETE' }
    );
    return res.deletedIds ?? [id];
  },

  /** Desfaz o soft delete: restaura com o mesmo id (grupo: vários). */
  async restoreTransaction(
    id: string,
    ids?: string[]
  ): Promise<SavedTransactionResult> {
    const res = await apiRequest<Transaction | SavedTransactionResult>(
      `/api/transactions/${encodeURIComponent(id)}/restore`,
      { method: 'POST', body: JSON.stringify(ids ? { ids } : {}) }
    );
    return 'transaction' in res ? res : { transaction: res };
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

  async copyBudgetsFromPreviousMonth(
    month: string
  ): Promise<{ created: Budget[]; skipped: number }> {
    return apiRequest('/api/budgets/copy-previous', {
      method: 'POST',
      body: JSON.stringify({ month }),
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
   * Aporte numa meta: com accountId movimenta dinheiro (transferência
   * para a conta vinculada ou despesa da conta); sem, é só registro.
   * Retorna o delta aplicado + ids para o Desfazer exato.
   */
  async contributeGoal(
    id: string,
    amountCents: number,
    accountId?: string
  ): Promise<{
    appliedCents: number;
    contributionId?: string;
    transactionId?: string;
    recordOnly: boolean;
  }> {
    const res = await apiRequest<{
      ok: boolean;
      appliedCents?: number;
      contributionId?: string;
      transactionId?: string;
      recordOnly?: boolean;
    }>(`/api/goals/${encodeURIComponent(id)}/contribute`, {
      method: 'POST',
      body: JSON.stringify({ amountCents, accountId }),
    });
    return {
      appliedCents: typeof res?.appliedCents === 'number' ? res.appliedCents : 0,
      contributionId: res?.contributionId,
      transactionId: res?.transactionId,
      recordOnly: res?.recordOnly ?? !accountId,
    };
  },

  async undoGoalContribution(
    id: string,
    contributionId: string
  ): Promise<{ appliedCents: number }> {
    const res = await apiRequest<{ ok: boolean; appliedCents?: number }>(
      `/api/goals/${encodeURIComponent(id)}/contributions/${encodeURIComponent(contributionId)}/undo`,
      { method: 'POST' }
    );
    return {
      appliedCents: typeof res?.appliedCents === 'number' ? res.appliedCents : 0,
    };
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
