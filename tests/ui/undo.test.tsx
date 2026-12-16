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
  loadData: mock(async (): Promise<LumenState> => makeState()),
  deleteTransaction: mock(async () => {}),
  restoreTransaction: mock(async (id: string) =>
    makeState().transactions.find((t) => t.id === id)
  ),
  contributeGoal: mock(async () => 0),
};

mock.module('../../src/data/apiClient', () => ({
  lumenApi: api,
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
    expect(api.deleteTransaction).toHaveBeenCalledWith('tx-cafe');

    const toast = must(toasts[toasts.length - 1], 'toast esperado');
    expect(toast.message).toBe('Transação excluída');
    expect(toast.action?.label).toBe('Desfazer');

    await act(async () => {
      toast.action?.onClick();
      await Promise.resolve();
      await Promise.resolve();
    });
    await flush();

    expect(api.restoreTransaction).toHaveBeenCalledWith('tx-cafe');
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
    api.contributeGoal.mockImplementation(
      async () => appliedQueue.shift() ?? 0
    );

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
    expect(api.contributeGoal).toHaveBeenCalledWith('goal-1', -10000);
    expect(must(hook.result.current.state.goals[0]).currentCents).toBe(90000);
  });
});
