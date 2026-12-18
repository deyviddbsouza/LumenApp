/**
 * Interface: Desfazer no toast, pelo hook real (useData) com a API
 * mockada — excluir transação restaura o mesmo id e desfazer aporte
 * reverte o delta realmente aplicado, não o valor digitado.
 */
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import { makeState } from './fixtures';
import type { LumenState } from '../../src/data/lumenRepository';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

const api = {
  // mock.module vaza pros outros arquivos de teste da mesma rodada:
  // updateProfile delega pro fetch (mockado em profileEmail.test.tsx)
  // pra não quebrar o fluxo de perfil quando este mock está ativo.
  updateProfile: mock(async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/auth/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao salvar perfil.');
    return body;
  }),
  // Idem para as ações destrutivas com senha (destructivePassword.test.tsx).
  deleteAccountProfile: mock(async (currentPassword: string) => {
    const res = await fetch('/api/auth/profile', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({ currentPassword }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao excluir conta.');
  }),
  clearData: mock(async (currentPassword: string) => {
    const res = await fetch('/api/data/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({ currentPassword }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao limpar dados.');
  }),
  // Idem para exportar dados e sair de todos os aparelhos
  // (profileDataSecurity.test.tsx).
  exportData: mock(async () => {
    const res = await fetch('/api/data/export', {
      headers: { 'X-Lumen-Client': '1' },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? 'Erro ao exportar dados.');
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="?([^";]+)"?/.exec(disposition);
    return { blob: await res.blob(), filename: match?.[1] ?? 'lumen-dados.json' };
  }),
  logoutAll: mock(async (currentPassword: string) => {
    const res = await fetch('/api/auth/logout-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({ currentPassword }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao sair de todos os aparelhos.');
  }),
  // Idem para preferências na conta (preferences.test.tsx).
  updatePreferences: mock(async (patch: Record<string, unknown>) => {
    const res = await fetch('/api/auth/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify(patch),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao salvar preferências.');
    return body;
  }),
  // Idem para o cadastro genérico (registerGeneric.test.tsx).
  register: mock(async (name: string, email: string, password: string) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({ name, email, password, acceptedTerms: true }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao criar conta.');
    return body;
  }),
  // Idem para o login com "Manter conectado" (loginRememberMe.test.tsx).
  login: mock(async (email: string, password: string, rememberMe = true) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({ email, password, rememberMe }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao entrar.');
    return body;
  }),
  // Idem para a revisão do login (loginReview.test.tsx): restauração
  // de sessão, esqueci a senha e logout delegam pro fetch mockado.
  me: mock(async () => {
    const res = await fetch('/api/auth/me', {
      headers: { 'X-Lumen-Client': '1' },
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as {
      user?: unknown;
    };
    return body.user ?? null;
  }),
  forgotPassword: mock(async (email: string) => {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({ email }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
    };
    if (!res.ok) throw new Error(body.error ?? 'Erro ao enviar o link.');
    return body;
  }),
  logout: mock(async () => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lumen-Client': '1' },
      body: JSON.stringify({}),
    }).catch(() => undefined);
  }),
  loadData: mock(async (): Promise<LumenState> => makeState()),
  deleteTransaction: mock(async (id: string) => [id]),
  restoreTransaction: mock(async (id: string) => ({
    transaction: makeState().transactions.find((t) => t.id === id),
  })),
  contributeGoal: mock(async () => ({ appliedCents: 0, recordOnly: true })),
  undoGoalContribution: mock(async () => ({ appliedCents: 0 })),
  deleteBudget: mock(async () => {}),
  saveBudget: mock(async (input: { category: string; limitCents: number }) => ({
    id: 'bud-novo',
    ...input,
  })),
  deleteGoal: mock(async () => {}),
  saveGoal: mock(
    async (input: {
      title: string;
      targetCents: number;
      currentCents: number;
      monthlyTargetCents: number;
      targetDate: string;
    }) => ({ id: 'goal-nova', ...input })
  ),
  deleteSubscription: mock(async () => {}),
  saveSubscription: mock(
    async (input: {
      name: string;
      category: string;
      amountCents: number;
      billingCycle: 'monthly' | 'yearly';
      nextBillingDate: string;
      status: 'active' | 'canceled';
    }) => ({ id: 'sub-nova', ...input })
  ),
};

mock.module('../../src/data/apiClient', () => ({
  lumenApi: api,
  clearDataETag: () => {},
  SESSION_EXPIRED_EVENT: 'lumen:session-expired',
}));

type UseData = typeof import('../../src/hooks/useData').useData;
let useData: UseData;

beforeAll(async () => {
  ({ useData } = await import('../../src/hooks/useData'));
});

interface ToastCall {
  message: string;
  kind?: string;
  action?: { label: string; onClick: () => void };
}

async function renderData() {
  const toasts: ToastCall[] = [];
  const showToast = (
    message: string,
    kind?: 'success' | 'error',
    action?: { label: string; onClick: () => void }
  ) => {
    toasts.push({ message, kind, action });
  };
  const hook = renderHook(() =>
    useData({
      showToast,
      askConfirm: () => {},
      txCategoryFilter: 'all',
      setTxCategoryFilter: () => {},
    })
  );
  await act(async () => {
    await hook.result.current.refreshData();
  });
  return { hook, toasts };
}

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

describe('Desfazer no toast (interface)', () => {
  test('excluir mostra Desfazer e desfazer restaura o mesmo id', async () => {
    api.loadData.mockImplementation(async () => makeState());
    const { hook, toasts } = await renderData();
    expect(
      hook.result.current.state.transactions.some((t) => t.id === 'tx-cafe')
    ).toBe(true);

    act(() => {
      hook.result.current.deleteTransactionWithUndo('tx-cafe');
    });
    await flush();

    expect(
      hook.result.current.state.transactions.some((t) => t.id === 'tx-cafe')
    ).toBe(false);
    expect(api.deleteTransaction).toHaveBeenCalledWith('tx-cafe', 'single');

    const toast = must(toasts[toasts.length - 1], 'toast esperado');
    expect(toast.message).toBe('Transação excluída');
    expect(toast.action?.label).toBe('Desfazer');

    await act(async () => {
      toast.action?.onClick();
      await Promise.resolve();
      await Promise.resolve();
    });
    await flush();

    expect(api.restoreTransaction).toHaveBeenCalledWith('tx-cafe', ['tx-cafe']);
    const restored = hook.result.current.state.transactions.find(
      (t) => t.id === 'tx-cafe'
    );
    expect(restored?.title).toBe('Café da manhã');
  });

  test('aporte acima do restante: toast mostra o aplicado e desfazer reverte o delta certo', async () => {
    const goalState = makeState({
      goals: [
        {
          id: 'goal-1',
          title: 'Viagem',
          targetCents: 100000,
          currentCents: 90000, // faltam R$ 100
          monthlyTargetCents: 0,
          targetDate: '2027-06-30',
        },
      ],
    });
    api.loadData.mockImplementation(async () => goalState);
    // Servidor limita ao restante: digitou 500, aplicou 100.
    const appliedQueue = [10000, -10000];
    api.contributeGoal.mockImplementation(async () => {
      const appliedCents = appliedQueue.shift() ?? 0;
      // O servidor gravou: o próximo loadData já traz o novo valor.
      const g = goalState.goals[0];
      if (g) g.currentCents += appliedCents;
      return { appliedCents, recordOnly: true };
    });

    const { hook, toasts } = await renderData();

    await act(async () => {
      await hook.result.current.handleContributeGoal('goal-1', 50000);
    });

    expect(must(hook.result.current.state.goals[0]).currentCents).toBe(100000);
    const toast = must(toasts[toasts.length - 1], 'toast esperado');
    expect(toast.message.replace(/\u00a0/g, ' ')).toContain('Só faltavam R$ 100,00');
    expect(toast.action?.label).toBe('Desfazer');

    await act(async () => {
      toast.action?.onClick();
      await Promise.resolve();
      await Promise.resolve();
    });
    await flush();

    // Desfez R$ 100 (o aplicado), não os R$ 500 digitados:
    // a meta volta exatamente aos R$ 900 de antes.
    expect(api.contributeGoal).toHaveBeenCalledWith('goal-1', -10000, undefined);
    expect(must(hook.result.current.state.goals[0]).currentCents).toBe(90000);
  });

  test('excluir planejamento/meta/assinatura é direto com Desfazer que recria os dados', async () => {
    api.loadData.mockImplementation(async () =>
      makeState({
        budgets: [{ id: 'bud-1', category: 'Alimentação', limitCents: 80000 }],
        goals: [
          {
            id: 'goal-1',
            title: 'Viagem',
            targetCents: 100000,
            currentCents: 30000,
            monthlyTargetCents: 10000,
            targetDate: '2027-06-30',
          },
        ],
        subscriptions: [
          {
            id: 'sub-1',
            name: 'Streaming',
            category: 'Assinaturas',
            amountCents: 3990,
            billingCycle: 'monthly',
            nextBillingDate: '2027-01-05',
            status: 'active',
          },
        ],
      })
    );
    const { hook, toasts } = await renderData();

    for (const [remove, gone, toastMessage] of [
      [
        () => hook.result.current.confirmDeleteBudget('bud-1'),
        () => hook.result.current.state.budgets.length === 0,
        'Planejamento excluído',
      ],
      [
        () => hook.result.current.confirmDeleteGoal('goal-1'),
        () => hook.result.current.state.goals.length === 0,
        'Meta excluída',
      ],
      [
        () => hook.result.current.confirmDeleteSubscription('sub-1'),
        () => hook.result.current.state.subscriptions.length === 0,
        'Assinatura excluída',
      ],
    ] as const) {
      act(remove);
      await flush();
      expect(gone()).toBe(true);
      const toast = must(toasts[toasts.length - 1], 'toast esperado');
      expect(toast.message).toBe(toastMessage);
      expect(toast.action?.label).toBe('Desfazer');
      await act(async () => {
        toast.action?.onClick();
        await Promise.resolve();
        await Promise.resolve();
      });
      await flush();
    }

    // Recriados com os mesmos dados (id novo), progresso da meta incluso.
    expect(api.saveBudget).toHaveBeenCalledWith({
      category: 'Alimentação',
      limitCents: 80000,
    });
    expect(must(hook.result.current.state.goals[0]).currentCents).toBe(30000);
    expect(must(hook.result.current.state.subscriptions[0]).name).toBe(
      'Streaming'
    );
  });

  test('falha de sync acende syncError e sucesso apaga (sem silêncio)', async () => {
    api.loadData.mockImplementation(async () => {
      throw Object.assign(new Error('sem rede'), { status: 0 });
    });
    const toasts: ToastCall[] = [];
    const hook = renderHook(() =>
      useData({
        showToast: (message, kind, action) => {
          toasts.push({ message, kind, action });
        },
        askConfirm: () => {},
        txCategoryFilter: 'all',
        setTxCategoryFilter: () => {},
      })
    );
    await act(async () => {
      await hook.result.current.refreshData(true);
    });
    expect(hook.result.current.syncError).toBe(true);
    expect(hook.result.current.hasLoadedData).toBe(false);

    api.loadData.mockImplementation(async () => makeState());
    await act(async () => {
      await hook.result.current.refreshData(true);
    });
    expect(hook.result.current.syncError).toBe(false);
    expect(hook.result.current.hasLoadedData).toBe(true);
  });
});
