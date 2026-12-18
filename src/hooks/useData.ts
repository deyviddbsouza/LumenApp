import { useCallback, useMemo, useRef, useState } from 'react';
import {
  createEmptyState,
  type LumenState,
} from '../data/lumenRepository';
import {
  clearDataETag,
  lumenApi,
  type SaveTransactionInput,
} from '../data/apiClient';
import {
  expandInstallments,
  installmentScopeTargets,
  type InstallmentScope,
} from '../utils/installments';
import { expandSplit, splitGroupMembers } from '../utils/transactionSplits';
import type { ConfirmRequest } from '../components/ConfirmDialog';
import type {
  Account,
  Budget,
  CreditCard,
  CustomCategory,
  Goal,
  ParsedQuickEntry,
  Subscription,
  Transaction,
} from '../types/lumen';
import {
  countCategoryUsage,
  moveCategoryRecordsToFallback,
  renameCategoryInRecords,
} from '../utils/categories';
import { formatBRL } from '../utils/formatters';
import { applyGoalContribution } from '../utils/planningInsights';
import { saveErrorMessage } from '../utils/connection';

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

  const handleSaveTransaction = async (
    txInput: SaveTransactionInput,
    existingId?: string
  ) => {
    const { installmentAmountMode, installmentScope, splits, ...input } = txInput;
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.transactions.find((t) => t.id === existingId)
      : undefined;
    // Otimista já com as parcelas futuras: fatura/planejamento veem o
    // grupo na hora; o servidor devolve as linhas definitivas.
    const optimisticGroup = !existingId
      ? expandInstallments({
          base: input,
          mode: installmentAmountMode ?? 'installment',
          groupId: `temp-group-${tempId}`,
          makeId: () => makeTempId(),
        })
      : null;
    // Divisão otimista: partes ligadas já na tela; ao editar, o grupo
    // antigo sai e entram as partes novas (rollback restaura tudo).
    const previousSplitMembers =
      existingId && previous?.splitGroupId
        ? splitGroupMembers(state.transactions, previous)
        : [];
    const optimisticSplit = splits
      ? expandSplit(
          input,
          splits,
          previous?.splitGroupId ?? `temp-split-${tempId}`,
          () => makeTempId()
        )
      : null;
    if (optimisticSplit && existingId) {
      optimisticSplit[0] = { ...optimisticSplit[0]!, id: existingId };
    }
    const optimistic = { ...input, id: tempId } as Transaction;
    const scopeTargets =
      existingId && previous && installmentScope && installmentScope !== 'single'
        ? installmentScopeTargets(state.transactions, previous, installmentScope)
        : [];
    const previousScoped = scopeTargets.map((t) => ({ ...t }));
    applyLocal((prev) => {
      if (existingId && (optimisticSplit || previousSplitMembers.length > 0)) {
        const memberIds = new Set(previousSplitMembers.map((t) => t.id));
        return {
          ...prev,
          transactions: [
            ...(optimisticSplit ?? [optimistic]),
            ...prev.transactions.filter(
              (t) => t.id !== existingId && !memberIds.has(t.id)
            ),
          ],
        };
      }
      if (existingId) {
        const scopedIds = new Set(scopeTargets.map((t) => t.id));
        return {
          ...prev,
          transactions: prev.transactions.map((t) => {
            if (t.id === existingId) return optimistic;
            if (!scopedIds.has(t.id)) return t;
            return {
              ...t,
              title: input.title,
              amountCents: input.amountCents,
              category: input.category,
              accountId: input.accountId,
              cardId: input.cardId,
              notes: input.notes,
            };
          }),
        };
      }
      return {
        ...prev,
        transactions: [...(optimisticSplit ?? optimisticGroup ?? [optimistic]), ...prev.transactions],
      };
    });
    try {
      const saved = await lumenApi.saveTransaction(txInput, existingId);
      applyLocal((prev) => {
        if (saved.installments && saved.installments.length > 0) {
          const savedIds = new Set(saved.installments.map((t) => t.id));
          const tempIds = new Set(
            (optimisticSplit ?? optimisticGroup ?? [optimistic]).map(
              (t) => t.id
            )
          );
          const memberIds = new Set(previousSplitMembers.map((t) => t.id));
          return {
            ...prev,
            transactions: [
              ...saved.installments,
              ...prev.transactions.filter(
                (t) =>
                  !tempIds.has(t.id) &&
                  !savedIds.has(t.id) &&
                  !memberIds.has(t.id)
              ),
            ],
          };
        }
        return {
          ...prev,
          transactions: prev.transactions.map((t) =>
            t.id === tempId ? saved.transaction : t
          ),
        };
      });
      showToast(
        splits && saved.installments
          ? `Lançamento dividido em ${saved.installments.length} categorias`
          : saved.installments && saved.installments.length > 1
            ? existingId
              ? `${saved.installments.length} parcelas atualizadas`
              : `Compra parcelada salva: ${saved.installments.length} parcelas`
            : 'Lançamento salvo'
      );
    } catch (err) {
      applyLocal((prev) => {
        if (previousSplitMembers.length > 0) {
          const optimisticIds = new Set(
            (optimisticSplit ?? [optimistic]).map((t) => t.id)
          );
          return {
            ...prev,
            transactions: [
              ...previousSplitMembers,
              ...prev.transactions.filter((t) => !optimisticIds.has(t.id)),
            ],
          };
        }
        if (previousScoped.length > 0) {
          const byId = new Map(previousScoped.map((t) => [t.id, t]));
          return {
            ...prev,
            transactions: prev.transactions.map((t) => byId.get(t.id) ?? t),
          };
        }
        const tempIds = new Set(
          (optimisticSplit ?? optimisticGroup ?? [optimistic]).map(
            (t) => t.id
          )
        );
        return {
          ...prev,
          transactions: previous
            ? prev.transactions.map((t) => (t.id === tempId ? previous : t))
            : prev.transactions.filter((t) => !tempIds.has(t.id)),
        };
      });
      void refreshData(true);
      showToast(saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'), 'error');
    }
  };

  const handleQuickCommit = async (entry: ParsedQuickEntry) => {
    const firstAccount = state.accounts[0];
    if (!firstAccount && !entry.cardId) return;
    await handleSaveTransaction({
      title: entry.title,
      amountCents: entry.amountCents,
      type: entry.type,
      category: entry.category,
      // Compra no cartão não ganha conta emprestada.
      accountId: entry.cardId ? '' : entry.accountId || firstAccount?.id || '',
      targetAccountId: entry.targetAccountId,
      cardId: entry.cardId,
      date: entry.date,
      status: entry.status,
      isRecurring: entry.isRecurring,
      installmentCurrent: entry.installmentTotal ? 1 : undefined,
      installmentTotal: entry.installmentTotal,
      installmentAmountMode: entry.installmentAmountMode,
    });
  };

  const handleImportTransactions = async (
    inputs: Array<Omit<Transaction, 'id'>>
  ): Promise<number> => {
    // Send in batches of 200 (endpoint limit is 500) so large statements
    // import progressively instead of failing as a whole.
    const BATCH_SIZE = 200;
    let imported = 0;
    try {
      for (let i = 0; i < inputs.length; i += BATCH_SIZE) {
        const batch = inputs.slice(i, i + BATCH_SIZE);
        const created = await lumenApi.importTransactions(batch);
        imported += created.length;
        applyLocal((prev) => ({
          ...prev,
          transactions: [...created, ...prev.transactions],
        }));
      }
    } catch (err) {
      if (imported > 0) {
        showToast(
          `${imported} lançamentos importados; o restante falhou. Tente importar o arquivo de novo — os repetidos serão detectados.`,
          'error'
        );
        return imported;
      }
      throw err;
    }
    showToast(
      imported === 1
        ? '1 lançamento importado'
        : `${imported} lançamentos importados`
    );
    return imported;
  };

  const handleTogglePaid = async (txId: string) => {
    if (guardTempItem(txId) || !beginInFlight(`tx:${txId}`)) return;
    const anchor = state.transactions.find((tx) => tx.id === txId);
    const groupIds = new Set(
      anchor?.splitGroupId
        ? splitGroupMembers(state.transactions, anchor).map((t) => t.id)
        : [txId]
    );
    const nextStatus = anchor?.status === 'paid' ? 'pending' : 'paid';
    applyLocal((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        groupIds.has(tx.id) ? { ...tx, status: nextStatus } : tx
      ),
    }));
    try {
      await lumenApi.toggleTransaction(txId);
    } catch (err) {
      showToast(saveErrorMessage(err, 'Não foi possível atualizar o lançamento. Tente de novo.'), 'error');
      void refreshData(true);
    } finally {
      endInFlight(`tx:${txId}`);
    }
  };

  /** Marca/desmarca "conferido com o extrato" (otimista, grupo inteiro). */
  const handleToggleReconciled = async (txId: string) => {
    if (guardTempItem(txId) || !beginInFlight(`reconciled:${txId}`)) return;
    const anchor = state.transactions.find((tx) => tx.id === txId);
    if (!anchor) {
      endInFlight(`reconciled:${txId}`);
      return;
    }
    const groupIds = new Set(
      anchor.splitGroupId
        ? splitGroupMembers(state.transactions, anchor).map((t) => t.id)
        : [txId]
    );
    const nextReconciled = !anchor.reconciledAt;
    const optimisticAt = nextReconciled ? new Date().toISOString() : undefined;
    applyLocal((prev) => ({
      ...prev,
      transactions: prev.transactions.map((tx) =>
        groupIds.has(tx.id) ? { ...tx, reconciledAt: optimisticAt } : tx
      ),
    }));
    try {
      const saved = await lumenApi.setTransactionReconciled(
        txId,
        nextReconciled
      );
      const byId = new Map(saved.map((t) => [t.id, t]));
      applyLocal((prev) => ({
        ...prev,
        transactions: prev.transactions.map((t) => byId.get(t.id) ?? t),
      }));
    } catch (err) {
      showToast(
        saveErrorMessage(err, 'Não foi possível marcar como conferido.'),
        'error'
      );
      void refreshData(true);
    } finally {
      endInFlight(`reconciled:${txId}`);
    }
  };

  /**
   * Exclui um lançamento direto (sem confirmação) e oferece Desfazer no
   * toast por ~6s. A exclusão é soft delete no servidor e o Desfazer
   * restaura o MESMO id (vínculos como parcelas seguem válidos). O
   * Desfazer espera a exclusão terminar — se ela falhar, o lançamento
   * continua visível no servidor e nada é restaurado (sem duplicar).
   */
  const deleteTransactionWithUndo = (
    txId: string,
    scope: InstallmentScope = 'single'
  ) => {
    if (guardTempItem(txId) || !beginInFlight(`delete-tx:${txId}`)) return;
    const tx = state.transactions.find((t) => t.id === txId);
    if (!tx) {
      endInFlight(`delete-tx:${txId}`);
      return;
    }
    const targets = tx.splitGroupId
      ? splitGroupMembers(state.transactions, tx)
      : installmentScopeTargets(state.transactions, tx, scope);
    const targetIds = new Set(targets.map((t) => t.id));
    applyLocal((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => !targetIds.has(t.id)),
    }));

    let deletedIds: string[] = [];
    const deletion = (async () => {
      try {
        deletedIds =
          (await lumenApi.deleteTransaction(txId, scope)) ?? [txId];
      } catch (err) {
        showToast(saveErrorMessage(err, 'Não foi possível excluir. Tente de novo.'), 'error');
        void refreshData(true);
      } finally {
        endInFlight(`delete-tx:${txId}`);
      }
    })();

    const restore = async () => {
      await deletion;
      if (deletedIds.length === 0) return; // exclusão falhou
      applyLocal((prev) => ({
        ...prev,
        transactions: [
          ...targets.filter(
            (target) => !prev.transactions.some((t) => t.id === target.id)
          ),
          ...prev.transactions,
        ],
      }));
      try {
        const saved = await lumenApi.restoreTransaction(txId, deletedIds);
        const restoredRows = saved.installments ?? [saved.transaction];
        const restoredIds = new Set(restoredRows.map((t) => t.id));
        applyLocal((prev) => ({
          ...prev,
          transactions: [
            ...restoredRows,
            ...prev.transactions.filter((t) => !restoredIds.has(t.id)),
          ],
        }));
        showToast(
          restoredRows.length > 1
            ? `${restoredRows.length} parcelas restauradas`
            : 'Transação restaurada'
        );
      } catch (err) {
        applyLocal((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => !targetIds.has(t.id)),
        }));
        showToast(
          saveErrorMessage(err, 'Não foi possível restaurar a transação. Confira a lista e recrie se precisar.'),
          'error'
        );
        void refreshData(true);
      }
    };

    showToast(
      targets.length > 1
        ? tx.splitGroupId
          ? `Lançamento dividido excluído (${targets.length} partes)`
          : `${targets.length} parcelas excluídas`
        : 'Transação excluída',
      'success',
      {
        label: 'Desfazer',
        onClick: () => void restore(),
      }
    );
  };


  /**
   * Ação em lote com confirmação já feita na tela: otimista com
   * rollback, excluir ganha Desfazer (restaura os mesmos ids).
   */
  const handleBulkTransactionAction = async (
    ids: string[],
    action: 'delete' | 'recategorize' | 'paid' | 'pending',
    category?: string
  ) => {
    const targets = state.transactions.filter((t) => ids.includes(t.id));
    if (targets.length === 0) return;
    if (targets.some((t) => guardTempItem(t.id))) return;
    const targetIds = new Set(targets.map((t) => t.id));
    applyLocal((prev) => ({
      ...prev,
      transactions:
        action === 'delete'
          ? prev.transactions.filter((t) => !targetIds.has(t.id))
          : prev.transactions.map((t) =>
              targetIds.has(t.id)
                ? action === 'recategorize'
                  ? { ...t, category: category ?? t.category }
                  : { ...t, status: action }
                : t
            ),
    }));
    try {
      const result = await lumenApi.bulkTransactionAction(
        [...targetIds],
        action,
        category
      );
      if (action !== 'delete' && result.transactions.length > 0) {
        const savedById = new Map(result.transactions.map((t) => [t.id, t]));
        applyLocal((prev) => ({
          ...prev,
          transactions: prev.transactions.map(
            (t) => savedById.get(t.id) ?? t
          ),
        }));
      }
      if (action === 'delete') {
        showToast(
          targets.length === 1
            ? '1 lançamento excluído'
            : `${targets.length} lançamentos excluídos`,
          'success',
          {
            label: 'Desfazer',
            onClick: () => {
              applyLocal((prev) => ({
                ...prev,
                transactions: [
                  ...targets.filter(
                    (target) =>
                      !prev.transactions.some((t) => t.id === target.id)
                  ),
                  ...prev.transactions,
                ],
              }));
              void lumenApi
                .restoreTransaction(result.affectedIds[0]!, result.affectedIds)
                .then(() => showToast('Lançamentos restaurados'))
                .catch((err) => {
                  showToast(
                    saveErrorMessage(err, 'Não foi possível restaurar.'),
                    'error'
                  );
                  void refreshData(true);
                });
            },
          }
        );
      } else {
        showToast(
          action === 'recategorize'
            ? `${targets.length} lançamento(s) em ${category}`
            : action === 'paid'
              ? `${targets.length} lançamento(s) marcados como pagos`
              : `${targets.length} lançamento(s) marcados como pendentes`
        );
      }
    } catch (err) {
      showToast(
        saveErrorMessage(err, 'Não foi possível aplicar a ação em lote.'),
        'error'
      );
      void refreshData(true);
    }
  };

  /**
   * Exclui direto (sem confirmação) com Desfazer no toast, para itens
   * SEM cascata (assinatura, planejamento, meta): o Desfazer recria o
   * item pela API existente com os mesmos dados (id novo — nada
   * referencia esses ids). Conta/cartão/categoria têm cascata e
   * continuam pedindo confirmação. O Desfazer espera a exclusão
   * terminar; se ela falhar, nada é recriado (sem duplicar).
   */
  const deleteItemWithUndo = <T extends { id: string }>(args: {
    item: T | undefined;
    excludedMessage: string;
    restoredMessage: string;
    removeLocal: () => void;
    addLocal: (item: T) => void;
    deleteRemote: (id: string) => Promise<void>;
    recreateRemote: (item: T) => Promise<T>;
  }) => {
    const { item } = args;
    if (!item) return;
    if (guardTempItem(item.id) || !beginInFlight(`delete:${item.id}`)) return;
    args.removeLocal();
    let deleted = false;
    const deletion = (async () => {
      try {
        await args.deleteRemote(item.id);
        deleted = true;
      } catch (err) {
        showToast(saveErrorMessage(err, 'Não foi possível excluir. Tente de novo.'), 'error');
        void refreshData(true);
      } finally {
        endInFlight(`delete:${item.id}`);
      }
    })();
    const restore = async () => {
      await deletion;
      if (!deleted) return;
      args.addLocal(item);
      try {
        const saved = await args.recreateRemote(item);
        args.removeLocal();
        args.addLocal(saved);
        showToast(args.restoredMessage);
      } catch (err) {
        args.removeLocal();
        showToast(
          saveErrorMessage(err, 'Não foi possível restaurar. Confira a lista e recrie se precisar.'),
          'error'
        );
        void refreshData(true);
      }
    };
    showToast(args.excludedMessage, 'success', {
      label: 'Desfazer',
      onClick: () => void restore(),
    });
  };

  /* ---------------- ACCOUNTS CRUD ---------------- */
  const handleSaveAccount = async (
    accInput: Omit<Account, 'id'>,
    existingId?: string,
    options?: { rethrow?: boolean }
  ) => {
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.accounts.find((a) => a.id === existingId)
      : undefined;
    const optimistic = { ...accInput, id: tempId } as Account;
    applyLocal((prev) => ({
      ...prev,
      accounts: existingId
        ? prev.accounts.map((a) => (a.id === existingId ? optimistic : a))
        : [...prev.accounts, optimistic],
    }));
    try {
      const saved = await lumenApi.saveAccount(accInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => (a.id === tempId ? saved : a)),
      }));
      showToast('Conta salva');
    } catch (err) {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        accounts: previous
          ? prev.accounts.map((a) => (a.id === tempId ? previous : a))
          : prev.accounts.filter((a) => a.id !== tempId),
      }));
      void refreshData(true);
      showToast(saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'), 'error');
      if (options?.rethrow) {
        throw err;
      }
    }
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
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.cards.find((c) => c.id === existingId)
      : undefined;
    const optimistic = { ...cardInput, id: tempId } as CreditCard;
    applyLocal((prev) => ({
      ...prev,
      cards: existingId
        ? prev.cards.map((c) => (c.id === existingId ? optimistic : c))
        : [...prev.cards, optimistic],
    }));
    try {
      const saved = await lumenApi.saveCard(cardInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        cards: prev.cards.map((c) => (c.id === tempId ? saved : c)),
      }));
      showToast('Cartão salvo');
    } catch (err) {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        cards: previous
          ? prev.cards.map((c) => (c.id === tempId ? previous : c))
          : prev.cards.filter((c) => c.id !== tempId),
      }));
      void refreshData(true);
      showToast(saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'), 'error');
    }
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
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.subscriptions.find((s) => s.id === existingId)
      : undefined;
    const optimistic = { ...subInput, id: tempId } as Subscription;
    applyLocal((prev) => ({
      ...prev,
      subscriptions: existingId
        ? prev.subscriptions.map((s) => (s.id === existingId ? optimistic : s))
        : [...prev.subscriptions, optimistic],
    }));
    try {
      const saved = await lumenApi.saveSubscription(subInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) => (s.id === tempId ? saved : s)),
      }));
      showToast('Assinatura salva');
      // Cobrança já vencida gera a ocorrência pendente na hora.
      void refreshData(true);
    } catch (err) {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        subscriptions: previous
          ? prev.subscriptions.map((s) => (s.id === tempId ? previous : s))
          : prev.subscriptions.filter((s) => s.id !== tempId),
      }));
      void refreshData(true);
      showToast(saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'), 'error');
    }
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
    deleteItemWithUndo({
      item: state.subscriptions.find((x) => x.id === subId),
      excludedMessage: 'Assinatura excluída',
      restoredMessage: 'Assinatura restaurada',
      removeLocal: () =>
        applyLocal((prev) => ({
          ...prev,
          subscriptions: prev.subscriptions.filter((x) => x.id !== subId),
        })),
      addLocal: (sub) =>
        applyLocal((prev) =>
          prev.subscriptions.some((x) => x.id === sub.id)
            ? prev
            : { ...prev, subscriptions: [...prev.subscriptions, sub] }
        ),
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
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.budgets.find((b) => b.id === existingId)
      : undefined;
    const optimistic = { ...budInput, id: tempId } as Budget;
    applyLocal((prev) => ({
      ...prev,
      budgets: existingId
        ? prev.budgets.map((b) => (b.id === existingId ? optimistic : b))
        : [...prev.budgets, optimistic],
    }));
    try {
      const saved = await lumenApi.saveBudget(budInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        budgets: prev.budgets.map((b) => (b.id === tempId ? saved : b)),
      }));
      showToast('Planejamento salvo');
    } catch (err) {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        budgets: previous
          ? prev.budgets.map((b) => (b.id === tempId ? previous : b))
          : prev.budgets.filter((b) => b.id !== tempId),
      }));
      void refreshData(true);
      showToast(saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'), 'error');
    }
  };

  const handleDeleteBudget = (budId: string) => {
    deleteItemWithUndo({
      item: state.budgets.find((b) => b.id === budId),
      excludedMessage: 'Planejamento excluído',
      restoredMessage: 'Planejamento restaurado',
      removeLocal: () =>
        applyLocal((prev) => ({
          ...prev,
          budgets: prev.budgets.filter((b) => b.id !== budId),
        })),
      addLocal: (bud) =>
        applyLocal((prev) =>
          prev.budgets.some((b) => b.id === bud.id)
            ? prev
            : { ...prev, budgets: [...prev.budgets, bud] }
        ),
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
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.goals.find((g) => g.id === existingId)
      : undefined;
    const optimistic = { ...goalInput, id: tempId } as Goal;
    applyLocal((prev) => ({
      ...prev,
      goals: existingId
        ? prev.goals.map((g) => (g.id === existingId ? optimistic : g))
        : [...prev.goals, optimistic],
    }));
    try {
      const saved = await lumenApi.saveGoal(goalInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        goals: prev.goals.map((g) => (g.id === tempId ? saved : g)),
      }));
      showToast('Meta salva');
    } catch (err) {
      // Roll back: restore the previous object on edit, remove only
      // brand-new optimistic items.
      applyLocal((prev) => ({
        ...prev,
        goals: previous
          ? prev.goals.map((g) => (g.id === tempId ? previous : g))
          : prev.goals.filter((g) => g.id !== tempId),
      }));
      void refreshData(true);
      showToast(saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'), 'error');
    }
  };

  const handleDeleteGoal = (goalId: string) => {
    deleteItemWithUndo({
      item: state.goals.find((g) => g.id === goalId),
      excludedMessage: 'Meta excluída',
      restoredMessage: 'Meta restaurada',
      removeLocal: () =>
        applyLocal((prev) => ({
          ...prev,
          goals: prev.goals.filter((g) => g.id !== goalId),
        })),
      addLocal: (goal) =>
        applyLocal((prev) =>
          prev.goals.some((g) => g.id === goal.id)
            ? prev
            : { ...prev, goals: [...prev.goals, goal] }
        ),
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
    const tempId = existingId ?? makeTempId();
    const previous = existingId
      ? state.categories.find((c) => c.id === existingId)
      : undefined;
    const optimistic = { ...catInput, id: tempId } as CustomCategory;
    const renamed =
      previous !== undefined && previous.name !== catInput.name;
    applyLocal((prev) => {
      const base = renamed
        ? renameCategoryInRecords(prev, previous.name, catInput.name)
        : prev;
      return {
        ...base,
        categories: existingId
          ? prev.categories.map((c) => (c.id === existingId ? optimistic : c))
          : [...prev.categories, optimistic],
      };
    });
    if (renamed && txCategoryFilter === previous.name) {
      setTxCategoryFilter(catInput.name);
    }
    try {
      const saved = await lumenApi.saveCategory(catInput, existingId);
      applyLocal((prev) => ({
        ...prev,
        categories: prev.categories.map((c) =>
          c.id === tempId ? saved : c
        ),
      }));
      showToast(existingId ? 'Categoria atualizada' : 'Categoria criada');
      return true;
    } catch (err) {
      void refreshData(true);
      showToast(
        err instanceof Error && err.message
          ? err.message
          : saveErrorMessage(err, 'Não foi possível salvar a categoria. Tente de novo.'),
        'error'
      );
      return false;
    }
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

  // Sem cascata: exclui direto com Desfazer (ver deleteItemWithUndo).
  const confirmDeleteSubscription = (subId: string) => handleDeleteSubscription(subId);

  // Sem cascata: exclui direto com Desfazer (ver deleteItemWithUndo).
  const confirmDeleteBudget = (budId: string) => handleDeleteBudget(budId);

  // Sem cascata: exclui direto com Desfazer (ver deleteItemWithUndo).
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
