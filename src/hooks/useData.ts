import { useCallback, useMemo, useRef, useState } from 'react';
import {
  createEmptyState,
  type LumenState,
} from '../data/lumenRepository';
import { clearDataETag, lumenApi } from '../data/apiClient';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import type {
  Account,
  Budget,
  CreditCard,
  CustomCategory,
  Goal,
  Subscription,
} from '../types/lumen';
import {
  countCategoryUsage,
  moveCategoryRecordsToFallback,
  renameCategoryInRecords,
} from '../utils/categories';
import { formatBRL } from '../utils/formatters';
import { applyGoalContribution } from '../utils/planningInsights';
import { saveErrorMessage } from '../utils/connection';
import {
  makeDeleteFromListWithUndo,
  makeOptimisticSave,
} from './optimistic';
import { useTransactionHandlers } from './useTransactionHandlers';

interface UseDataParams {
  showToast: (
    message: string,
    kind?: 'success' | 'error',
    action?: { label: string; onClick: () => void }
  ) => void;
  askConfirm: (request: ConfirmRequest) => void;
  txCategoryFilter: string;
  setTxCategoryFilter: (filter: string) => void;
}

/**
 * Dados financeiros: carregamento, guarda anti-refresh-obsoleto,
 * mutações otimistas com rollback e todos os handlers de CRUD.
 * Comportamento idêntico ao que vivia no App.
 */
export function useData({
  showToast,
  askConfirm,
  txCategoryFilter,
  setTxCategoryFilter,
}: UseDataParams) {
  const [state, setState] = useState<LumenState>(() => createEmptyState());
  const [loadingData, setLoadingData] = useState(false);
  // Falha de carregamento/sync visível (banner com Tentar de novo):
  // nunca deixar dado velho ou tela vazia fingindo que está tudo bem.
  const [syncError, setSyncError] = useState(false);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const clearResolveRef = useRef<((cleared: boolean) => void) | null>(null);
  const makeTempId = () =>
    `temp-${
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    }`;
  /** Blocks actions on optimistic items not yet confirmed by the server. */
  const guardTempItem = useCallback(
    (id: string): boolean => {
      if (!id.startsWith('temp-')) return false;
      showToast('Aguarde a confirmação do salvamento para continuar.', 'error');
      return true;
    },
    [showToast]
  );

  const mutationVersionRef = useRef(0);
  const payingInvoiceRef = useRef(false);
  // Ações por item em andamento: toque duplo não alterna/aporta duas vezes.
  const inFlightRef = useRef<Set<string>>(new Set());
  const beginInFlight = (key: string) => {
    if (inFlightRef.current.has(key)) return false;
    inFlightRef.current.add(key);
    return true;
  };
  const endInFlight = (key: string) => inFlightRef.current.delete(key);
  const applyLocal = useCallback(
    (updater: (prev: LumenState) => LumenState) => {
      mutationVersionRef.current += 1;
      setState(updater);
    },
    []
  );

  const refreshData = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingData(true);
    }
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const versionAtStart = mutationVersionRef.current;
        const data = await lumenApi.loadData();
        if (data === null) {
          // 304: nada mudou no servidor — estado atual continua,
          // sem substituir (nem re-renderizar) à toa.
          setSyncError(false);
          setHasLoadedData(true);
          return;
        }
        if (mutationVersionRef.current === versionAtStart) {
          setState(data);
          setSyncError(false);
          setHasLoadedData(true);
          // Ocorrências de assinatura/recorrente geradas neste
          // carregamento: avisa uma vez (o servidor só conta as
          // novas), principalmente quando são várias atrasadas.
          const generated = data.generatedOccurrences;
          if (generated && (generated.count > 0 || generated.skippedBacklog)) {
            const skipped = generated.skippedBacklog ?? 0;
            showToast(
              (generated.count === 1
                ? '1 lançamento de assinatura/recorrente foi gerado como pendente.'
                : generated.count > 1
                  ? `${generated.count} lançamentos de assinaturas/recorrentes foram gerados como pendentes.`
                  : '') +
                (skipped > 0
                  ? `${generated.count > 0 ? ' ' : ''}${skipped} ocorrência(s) antiga(s) não foram geradas retroativamente — lance à mão se valerem.`
                  : '')
            );
          }
          return;
        }
        // Something changed locally while loading: fetch again instead of
        // applying the stale snapshot.
      }
    } catch (err) {
      // 401 = sessão expirada: o fluxo global volta pro login, sem banner.
      const status = (err as { status?: unknown } | null)?.status;
      if (status !== 401) setSyncError(true);
      if (!silent) {
        throw new Error('Falha ao carregar dados financeiros.');
      }
    } finally {
      if (!silent) {
        setLoadingData(false);
      }
    }
  }, [showToast]);


  /** Invalida refresh em andamento e zera os dados (logout/expiração). */
  const resetData = useCallback(() => {
    clearDataETag();
    mutationVersionRef.current += 1;
    setState(createEmptyState());
    setSyncError(false);
    setHasLoadedData(false);
  }, []);

  const existingBudgetCategories = useMemo(
    () => state.budgets.map((b) => b.category),
    [state.budgets]
  );

  // Salvar otimista com rollback e excluir com Desfazer, genéricos
  // (ver optimistic.ts): as entidades só declaram coleção, chamada
  // remota e mensagens — a semântica é a mesma de antes.
  const optimisticDeps = {
    applyLocal,
    showToast,
    refreshData,
    makeTempId,
    guardTempItem,
    beginInFlight,
    endInFlight,
  };
  const saveItemOptimistic = makeOptimisticSave(optimisticDeps);
  const deleteFromListWithUndo = makeDeleteFromListWithUndo(optimisticDeps);

  const {
    handleSaveTransaction,
    handleQuickCommit,
    handleImportTransactions,
    handleTogglePaid,
    handleToggleReconciled,
    deleteTransactionWithUndo,
    handleBulkTransactionAction,
  } = useTransactionHandlers({ state, ...optimisticDeps });

  /* ---------------- ACCOUNTS CRUD ---------------- */
  const handleSaveAccount = async (
    accInput: Omit<Account, 'id'>,
    existingId?: string,
    options?: { rethrow?: boolean }
  ) => {
    await saveItemOptimistic({
      input: accInput,
      existingId,
      current: state.accounts,
      listOf: (prev) => prev.accounts,
      withList: (prev, accounts) => ({ ...prev, accounts }),
      saveRemote: (input, id) => lumenApi.saveAccount(input, id),
      savedMessage: 'Conta salva',
      rethrow: options?.rethrow,
    });
  };

  /**
   * Ajuste de saldo = lançamento datado "Ajuste de saldo" criado
   * pelo servidor pela diferença até o alvo. Não reescreve o saldo
   * inicial nem o histórico; o lançamento aparece na lista e pode
   * ser editado/excluído (o saldo acompanha).
   */
  const handleAdjustAccountBalance = async (
    acc: Account,
    targetBalanceCents: number,
    // Mantido por compatibilidade com a importação: o servidor
    // recalcula do banco (importação já gravada), sem contar duas vezes.
    _knownCurrentBalanceCents?: number
  ) => {
    if (guardTempItem(acc.id)) {
      throw new Error('Conta ainda está salvando. Tente de novo.');
    }
    const { transaction } = await lumenApi.adjustAccountBalance(
      acc.id,
      targetBalanceCents
    );
    if (transaction) {
      applyLocal((prev) => ({
        ...prev,
        transactions: [
          transaction,
          ...prev.transactions.filter((t) => t.id !== transaction.id),
        ],
      }));
      showToast('Saldo ajustado — lançamento de ajuste criado');
    }
  };

  /**
   * Excluir conta: soft delete em cascata no servidor (conta +
   * lançamentos), com Desfazer que restaura tudo com os mesmos
   * ids. Assinaturas mantêm o vínculo (geração pausa até restaurar
   * ou o purge de 30 dias desvincular).
   */
  const handleDeleteAccount = async (accId: string) => {
    const account = state.accounts.find((a) => a.id === accId);
    const linkedTxs = state.transactions.filter(
      (t) => t.accountId === accId || t.targetAccountId === accId
    );
    const linkedIds = new Set(linkedTxs.map((t) => t.id));
    applyLocal((prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== accId),
      transactions: prev.transactions.filter((t) => !linkedIds.has(t.id)),
    }));
    let deleted = false;
    const deletion = (async () => {
      try {
        await lumenApi.deleteAccount(accId);
        deleted = true;
      } catch (err) {
        showToast(saveErrorMessage(err, 'Não foi possível excluir a conta. Tente de novo.'), 'error');
        void refreshData(true);
      }
    })();
    showToast('Conta excluída', 'success', {
      label: 'Desfazer',
      onClick: () => {
        void (async () => {
          await deletion;
          if (!deleted || !account) return;
          applyLocal((prev) => ({
            ...prev,
            accounts: prev.accounts.some((a) => a.id === accId)
              ? prev.accounts
              : [...prev.accounts, account],
            transactions: [
              ...linkedTxs.filter(
                (t) => !prev.transactions.some((x) => x.id === t.id)
              ),
              ...prev.transactions,
            ],
          }));
          try {
            await lumenApi.restoreAccount(accId);
            showToast('Conta restaurada');
          } catch (err) {
            showToast(
              saveErrorMessage(err, 'Não foi possível restaurar a conta.'),
              'error'
            );
            void refreshData(true);
          }
        })();
      },
    });
  };

  /* ---------------- CARDS CRUD ---------------- */
  const handleSaveCard = async (
    cardInput: Omit<CreditCard, 'id'>,
    existingId?: string
  ) => {
    await saveItemOptimistic({
      input: cardInput,
      existingId,
      current: state.cards,
      listOf: (prev) => prev.cards,
      withList: (prev, cards) => ({ ...prev, cards }),
      saveRemote: (input, id) => lumenApi.saveCard(input, id),
      savedMessage: 'Cartão salvo',
    });
  };

  /** Excluir cartão: soft delete em cascata com Desfazer (idem conta). */
  const handleDeleteCard = async (cardId: string) => {
    const card = state.cards.find((c) => c.id === cardId);
    const linkedTxs = state.transactions.filter((t) => t.cardId === cardId);
    const linkedIds = new Set(linkedTxs.map((t) => t.id));
    applyLocal((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId),
      transactions: prev.transactions.filter((t) => !linkedIds.has(t.id)),
    }));
    let deleted = false;
    const deletion = (async () => {
      try {
        await lumenApi.deleteCard(cardId);
        deleted = true;
      } catch (err) {
        showToast(saveErrorMessage(err, 'Não foi possível excluir o cartão. Tente de novo.'), 'error');
        void refreshData(true);
      }
    })();
    showToast('Cartão excluído', 'success', {
      label: 'Desfazer',
      onClick: () => {
        void (async () => {
          await deletion;
          if (!deleted || !card) return;
          applyLocal((prev) => ({
            ...prev,
            cards: prev.cards.some((c) => c.id === cardId)
              ? prev.cards
              : [...prev.cards, card],
            transactions: [
              ...linkedTxs.filter(
                (t) => !prev.transactions.some((x) => x.id === t.id)
              ),
              ...prev.transactions,
            ],
          }));
          try {
            await lumenApi.restoreCard(cardId);
            showToast('Cartão restaurado');
          } catch (err) {
            showToast(
              saveErrorMessage(err, 'Não foi possível restaurar o cartão.'),
              'error'
            );
            void refreshData(true);
          }
        })();
      },
    });
  };

  const handlePayCardInvoice = async (cardId: string, accountId: string) => {
    if (payingInvoiceRef.current) return;
    if (guardTempItem(cardId) || guardTempItem(accountId)) return;
    payingInvoiceRef.current = true;
    try {
      await lumenApi.payCardInvoice(cardId, accountId);
      await refreshData(true);
      showToast('Fatura paga');
    } catch (err) {
      showToast(saveErrorMessage(err, 'Não foi possível pagar a fatura. Tente de novo.'), 'error');
      void refreshData(true);
    } finally {
      payingInvoiceRef.current = false;
    }
  };

  /* ---------------- SUBSCRIPTIONS CRUD ---------------- */
  const handleSaveSubscription = async (
    subInput: Omit<Subscription, 'id'>,
    existingId?: string
  ) => {
    await saveItemOptimistic({
      input: subInput,
      existingId,
      current: state.subscriptions,
      listOf: (prev) => prev.subscriptions,
      withList: (prev, subscriptions) => ({ ...prev, subscriptions }),
      saveRemote: (input, id) => lumenApi.saveSubscription(input, id),
      savedMessage: 'Assinatura salva',
      // Cobrança já vencida gera a ocorrência pendente na hora.
      onSaved: () => void refreshData(true),
    });
  };

  const handleToggleSubscription = async (subId: string) => {
    if (guardTempItem(subId) || !beginInFlight(`sub:${subId}`)) return;
    applyLocal((prev) => ({
      ...prev,
      subscriptions: prev.subscriptions.map((sub) =>
        sub.id === subId
          ? { ...sub, status: sub.status === 'active' ? 'canceled' : 'active' }
          : sub
      ),
    }));
    try {
      await lumenApi.toggleSubscription(subId);
      // Reativar com cobrança vencida gera as ocorrências pendentes.
      void refreshData(true);
    } catch (err) {
      showToast(saveErrorMessage(err, 'Não foi possível atualizar a assinatura. Tente de novo.'), 'error');
      void refreshData(true);
    } finally {
      endInFlight(`sub:${subId}`);
    }
  };

  const handleDeleteSubscription = (subId: string) => {
    deleteFromListWithUndo({
      item: state.subscriptions.find((x) => x.id === subId),
      excludedMessage: 'Assinatura excluída',
      restoredMessage: 'Assinatura restaurada',
      listOf: (prev) => prev.subscriptions,
      withList: (prev, subscriptions) => ({ ...prev, subscriptions }),
      deleteRemote: (id) => lumenApi.deleteSubscription(id),
      recreateRemote: (sub) => {
        const { id: _id, ...rest } = sub;
        return lumenApi.saveSubscription(rest);
      },
    });
  };

  /* ---------------- BUDGETS CRUD ---------------- */
  const handleSaveBudget = async (
    budInput: Omit<Budget, 'id'>,
    existingId?: string
  ) => {
    await saveItemOptimistic({
      input: budInput,
      existingId,
      current: state.budgets,
      listOf: (prev) => prev.budgets,
      withList: (prev, budgets) => ({ ...prev, budgets }),
      saveRemote: (input, id) => lumenApi.saveBudget(input, id),
      savedMessage: 'Planejamento salvo',
    });
  };

  const handleDeleteBudget = (budId: string) => {
    deleteFromListWithUndo({
      item: state.budgets.find((x) => x.id === budId),
      excludedMessage: 'Planejamento excluído',
      restoredMessage: 'Planejamento restaurado',
      listOf: (prev) => prev.budgets,
      withList: (prev, budgets) => ({ ...prev, budgets }),
      deleteRemote: (id) => lumenApi.deleteBudget(id),
      recreateRemote: (bud) => {
        const { id: _id, ...rest } = bud;
        return lumenApi.saveBudget(rest);
      },
    });
  };

  /* ---------------- GOALS CRUD ---------------- */
  const handleSaveGoal = async (
    goalInput: Omit<Goal, 'id'>,
    existingId?: string
  ) => {
    await saveItemOptimistic({
      input: goalInput,
      existingId,
      current: state.goals,
      listOf: (prev) => prev.goals,
      withList: (prev, goals) => ({ ...prev, goals }),
      saveRemote: (input, id) => lumenApi.saveGoal(input, id),
      savedMessage: 'Meta salva',
    });
  };

  const handleDeleteGoal = (goalId: string) => {
    deleteFromListWithUndo({
      item: state.goals.find((x) => x.id === goalId),
      excludedMessage: 'Meta excluída',
      restoredMessage: 'Meta restaurada',
      listOf: (prev) => prev.goals,
      withList: (prev, goals) => ({ ...prev, goals }),
      deleteRemote: (id) => lumenApi.deleteGoal(id),
      recreateRemote: (goal) => {
        const { id: _id, ...rest } = goal;
        return lumenApi.saveGoal(rest);
      },
    });
  };

  const contributeGoal = async (
    goalId: string,
    amountCents: number,
    undoable: boolean,
    accountId?: string
  ): Promise<boolean> => {
    if (guardTempItem(goalId) || !beginInFlight(`goal:${goalId}`)) return false;
    const goalBefore = state.goals.find((g) => g.id === goalId);
    // Otimista só quando o progresso sobe em currentCents (só
    // registro ou despesa sem conta vinculada). Transferência para
    // a vinculada sobe pela variação do saldo: resincroniza.
    const incrementsManual =
      amountCents > 0 && (!accountId || !goalBefore?.linkedAccountId);
    if (incrementsManual || amountCents < 0) {
      applyLocal((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id === goalId
            ? {
                ...g,
                currentCents: applyGoalContribution(g, amountCents)
                  .nextCurrentCents,
              }
            : g
        ),
      }));
    }
    try {
      const result = await lumenApi.contributeGoal(
        goalId,
        amountCents,
        accountId
      );
      const appliedCents = result.appliedCents;
      // Lançamento/histórico novos: resincroniza para a tela mostrar
      // saldo, transação e ritmo reais.
      void refreshData(true);
      if (undoable && amountCents > 0) {
        if (appliedCents <= 0) {
          showToast('Meta já atingida — nenhum aporte registrado');
        } else {
          const suffix = result.recordOnly
            ? ' (só registro, sem movimentar conta)'
            : '';
          const message =
            appliedCents < amountCents
              ? `Só faltavam ${formatBRL(appliedCents)} — aporte de ${formatBRL(appliedCents)} registrado${suffix}`
              : `Aporte de ${formatBRL(appliedCents)} registrado${suffix}`;
          showToast(message, 'success', {
            label: 'Desfazer',
            onClick: () => {
              const undo = result.contributionId
                ? lumenApi
                    .undoGoalContribution(goalId, result.contributionId)
                    .then(() => {
                      void refreshData(true);
                      return true;
                    })
                : contributeGoal(goalId, -appliedCents, false);
              void undo.then((ok) => {
                if (ok) showToast('Aporte desfeito');
              });
            },
          });
        }
      }
      return true;
    } catch (err) {
      showToast(saveErrorMessage(err, 'Não foi possível registrar o aporte. Tente de novo.'), 'error');
      void refreshData(true);
      return false;
    } finally {
      endInFlight(`goal:${goalId}`);
    }
  };

  const handleContributeGoal = async (
    goalId: string,
    amountCents: number,
    accountId?: string
  ) => {
    await contributeGoal(goalId, amountCents, true, accountId);
  };

  const handleCopyBudgetsFromPreviousMonth = async (month: string) => {
    try {
      const result = await lumenApi.copyBudgetsFromPreviousMonth(month);
      await refreshData(true);
      showToast(
        result.created.length > 0
          ? `${result.created.length} orçamento(s) copiado(s) do mês anterior`
          : 'Nada para copiar: este mês já tem os orçamentos do anterior'
      );
    } catch (err) {
      showToast(
        saveErrorMessage(err, 'Não foi possível copiar os orçamentos.'),
        'error'
      );
    }
  };

  /* ---------------- CUSTOM CATEGORIES CRUD ---------------- */
  const handleSaveCategory = async (
    catInput: Omit<CustomCategory, 'id' | 'createdAt'>,
    existingId?: string
  ): Promise<boolean> => {
    const previous = existingId
      ? state.categories.find((c) => c.id === existingId)
      : undefined;
    const renamed =
      previous !== undefined && previous.name !== catInput.name;
    return saveItemOptimistic({
      input: catInput,
      existingId,
      current: state.categories,
      listOf: (prev) => prev.categories,
      withList: (prev, categories) => ({ ...prev, categories }),
      saveRemote: (input, id) => lumenApi.saveCategory(input, id),
      savedMessage: (id) => (id ? 'Categoria atualizada' : 'Categoria criada'),
      optimisticExtra: (prev) =>
        renamed && previous
          ? renameCategoryInRecords(prev, previous.name, catInput.name)
          : prev,
      onOptimistic: () => {
        if (renamed && previous && txCategoryFilter === previous.name) {
          setTxCategoryFilter(catInput.name);
        }
      },
      // Renomear em cascata não tem rollback local: o refresh
      // silencioso traz o estado do servidor, como antes.
      rollback: 'refresh-only',
      errorMessage: (err) =>
        err instanceof Error && err.message
          ? err.message
          : saveErrorMessage(
              err,
              'Não foi possível salvar a categoria. Tente de novo.'
            ),
    });
  };

  const handleDeleteCategory = async (category: CustomCategory) => {
    applyLocal((prev) => {
      const moved = moveCategoryRecordsToFallback(prev, category.name);
      return {
        ...moved,
        categories: prev.categories.filter((c) => c.id !== category.id),
      };
    });
    if (txCategoryFilter === category.name) {
      setTxCategoryFilter('all');
    }
    try {
      await lumenApi.deleteCategory(category.id);
      showToast('Categoria excluída');
    } catch (err) {
      void refreshData(true);
      showToast(
        err instanceof Error && err.message
          ? err.message
          : saveErrorMessage(err, 'Não foi possível excluir a categoria. Tente de novo.'),
        'error'
      );
    }
  };

  const confirmDeleteCategory = (category: CustomCategory) => {
    if (guardTempItem(category.id)) return;
    const usage = countCategoryUsage(category.name, state);
    const parts: string[] = [];
    if (usage.transactions > 0) {
      parts.push(
        `${usage.transactions} lançamento(s) vão para “${category.kind === 'income' ? 'Receitas' : 'Outros'}”`
      );
    }
    if (usage.subscriptions > 0) {
      parts.push(`${usage.subscriptions} assinatura(s) vão para “Outros”`);
    }
    if (usage.budgets > 0) {
      parts.push('o planejamento dela será removido');
    }
    askConfirm({
      title: 'Excluir categoria?',
      description:
        parts.length > 0
          ? `A categoria “${category.name}” será apagada: ${parts.join('; ')}.`
          : `A categoria “${category.name}” será apagada permanentemente.`,
      confirmLabel: 'Excluir categoria',
      onConfirm: () => handleDeleteCategory(category),
    });
  };

  /* ---- Destructive actions: ask first (transação individual tem
     Desfazer no toast, então exclui direto — ver deleteTransactionWithUndo) ---- */
  const confirmDeleteAccount = (accId: string) => {
    if (guardTempItem(accId)) return;
    const acc = state.accounts.find((a) => a.id === accId);
    const txCount = state.transactions.filter(
      (t) => t.accountId === accId || t.targetAccountId === accId
    ).length;
    askConfirm({
      title: 'Excluir conta?',
      description: acc
        ? `A conta "${acc.institution} · ${acc.name}" e seus ${txCount} lançamento(s) serão excluídos. Dá para desfazer logo depois; após 30 dias, a exclusão vira definitiva. Assinaturas vinculadas pausam a geração até restaurar.`
        : 'Esta conta e seus lançamentos serão excluídos, com Desfazer logo depois.',
      confirmLabel: 'Excluir conta',
      onConfirm: () => handleDeleteAccount(accId),
    });
  };

  const confirmDeleteCard = (cardId: string) => {
    if (guardTempItem(cardId)) return;
    const card = state.cards.find((c) => c.id === cardId);
    const txCount = state.transactions.filter((t) => t.cardId === cardId).length;
    askConfirm({
      title: 'Excluir cartão?',
      description: card
        ? `O cartão "${card.issuer} ${card.name}" e seus ${txCount} lançamento(s), incluindo a fatura em aberto, serão excluídos. Dá para desfazer logo depois; após 30 dias, a exclusão vira definitiva.`
        : 'Este cartão e seus lançamentos serão excluídos, com Desfazer logo depois.',
      confirmLabel: 'Excluir cartão',
      onConfirm: () => handleDeleteCard(cardId),
    });
  };

  // Sem cascata: exclui direto com Desfazer (ver deleteFromListWithUndo).
  const confirmDeleteSubscription = (subId: string) => handleDeleteSubscription(subId);

  // Sem cascata: exclui direto com Desfazer (ver deleteFromListWithUndo).
  const confirmDeleteBudget = (budId: string) => handleDeleteBudget(budId);

  // Sem cascata: exclui direto com Desfazer (ver deleteFromListWithUndo).
  const confirmDeleteGoal = (goalId: string) => handleDeleteGoal(goalId);

  const handleClearAllData = (): Promise<boolean> =>
    new Promise((resolve) => {
      clearResolveRef.current = resolve;
      askConfirm({
        title: 'Limpar meus dados?',
        description:
          'Isso apaga permanentemente todas as suas contas, cartões, lançamentos, planejamentos, metas e assinaturas. Sua conta de acesso continua existindo, mas os dados financeiros não poderão ser recuperados.',
        confirmLabel: 'Sim, apagar tudo',
        // Destrutivo e irreversível: reautenticação com a senha atual,
        // igual à exclusão de conta. Erro (senha errada) volta pro
        // modal, que continua aberto — nada é apagado nem resolvido.
        requiresPassword: true,
        onConfirm: async (currentPassword) => {
          await lumenApi.clearData(currentPassword ?? '');
          applyLocal(() => createEmptyState());
          showToast('Dados financeiros apagados');
          clearResolveRef.current?.(true);
          clearResolveRef.current = null;
        },
      });
    });

  return {
    state,
    loadingData,
    syncError,
    hasLoadedData,
    refreshData,
    resetData,
    guardTempItem,
    existingBudgetCategories,
    clearResolveRef,
    handleSaveTransaction,
    handleQuickCommit,
    handleImportTransactions,
    handleTogglePaid,
    handleToggleReconciled,
    deleteTransactionWithUndo,
    handleBulkTransactionAction,
    handleSaveAccount,
    handleAdjustAccountBalance,
    handleDeleteAccount,
    handleSaveCard,
    handleDeleteCard,
    handlePayCardInvoice,
    handleSaveSubscription,
    handleToggleSubscription,
    handleDeleteSubscription,
    handleSaveBudget,
    handleDeleteBudget,
    handleSaveGoal,
    handleDeleteGoal,
    handleContributeGoal,
    handleCopyBudgetsFromPreviousMonth,
    handleSaveCategory,
    handleDeleteCategory,
    confirmDeleteCategory,
    confirmDeleteAccount,
    confirmDeleteCard,
    confirmDeleteSubscription,
    confirmDeleteBudget,
    confirmDeleteGoal,
    handleClearAllData,
  };
}
