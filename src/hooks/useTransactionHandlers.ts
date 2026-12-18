import type { LumenState } from '../data/lumenRepository';
import { lumenApi, type SaveTransactionInput } from '../data/apiClient';
import {
  expandInstallments,
  installmentScopeTargets,
  type InstallmentScope,
} from '../utils/installments';
import { expandSplit, splitGroupMembers } from '../utils/transactionSplits';
import type { ParsedQuickEntry, Transaction } from '../types/lumen';
import { saveErrorMessage } from '../utils/connection';
import type { OptimisticDeps } from './optimistic';

export interface TransactionHandlersDeps extends OptimisticDeps {
  state: LumenState;
}

/**
 * Handlers de transações (salvar com parcelas/split, lançamento
 * rápido, importação, alternar pago/conferido, excluir com Desfazer
 * e ações em lote). Extraídos de useData sem mudança de comportamento;
 * o estado continua morando no useData e chega por deps a cada render.
 */
export function useTransactionHandlers(deps: TransactionHandlersDeps) {
  const {
    state,
    applyLocal,
    showToast,
    refreshData,
    makeTempId,
    guardTempItem,
    beginInFlight,
    endInFlight,
  } = deps;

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

  return {
    handleSaveTransaction,
    handleQuickCommit,
    handleImportTransactions,
    handleTogglePaid,
    handleToggleReconciled,
    deleteTransactionWithUndo,
    handleBulkTransactionAction,
  };
}
