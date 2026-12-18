import type { LumenState } from '../data/lumenRepository';
import { saveErrorMessage } from '../utils/connection';

/**
 * Padrões otimistas compartilhados do useData: salvar com rollback e
 * excluir com Desfazer. Antes cada entidade repetia o mesmo bloco
 * (tempId, otimista, troca pelo salvo, rollback restaurando o
 * anterior ou removendo o novo, toast e refresh silencioso).
 * Semântica preservada: mesmos toasts, mesmo refresh, ETag intacto
 * (refresh continua passando pelo loadData com If-None-Match).
 */
export interface OptimisticDeps {
  applyLocal: (updater: (prev: LumenState) => LumenState) => void;
  showToast: (
    message: string,
    kind?: 'success' | 'error',
    action?: { label: string; onClick: () => void }
  ) => void;
  refreshData: (silent?: boolean) => Promise<void>;
  makeTempId: () => string;
  guardTempItem: (id: string) => boolean;
  beginInFlight: (key: string) => boolean;
  endInFlight: (key: string) => void;
}

export interface OptimisticSaveArgs<T extends { id: string }, Input> {
  input: Input;
  existingId?: string;
  /** Lista atual (para achar o item anterior em edição). */
  current: T[];
  listOf: (state: LumenState) => T[];
  withList: (state: LumenState, list: T[]) => LumenState;
  saveRemote: (input: Input, existingId?: string) => Promise<T>;
  savedMessage: string | ((existingId?: string) => string);
  /** Efeito extra no estado ao aplicar o otimista (ex.: renomear categoria). */
  optimisticExtra?: (prev: LumenState, optimistic: T) => LumenState;
  /** Efeito fora do estado logo após o otimista (ex.: filtro de categoria). */
  onOptimistic?: () => void;
  /** Após salvar e trocar pelo definitivo (ex.: refresh de assinatura). */
  onSaved?: () => void;
  /**
   * 'restore' (padrão): volta o item anterior / remove o novo.
   * 'refresh-only': não mexe local, só resincroniza (categoria, cujo
   * renomear em cascata é refeito pelo refresh).
   */
  rollback?: 'restore' | 'refresh-only';
  errorMessage?: (err: unknown) => string;
  rethrow?: boolean;
}

export function makeOptimisticSave(deps: OptimisticDeps) {
  return async function saveItemOptimistic<T extends { id: string }, Input>(
    args: OptimisticSaveArgs<T, Input>
  ): Promise<boolean> {
    const { input, existingId } = args;
    const tempId = existingId ?? deps.makeTempId();
    const previous = existingId
      ? args.current.find((item) => item.id === existingId)
      : undefined;
    const optimistic = { ...input, id: tempId } as unknown as T;
    deps.applyLocal((prev) => {
      const base = args.optimisticExtra
        ? args.optimisticExtra(prev, optimistic)
        : prev;
      const list = args.listOf(prev);
      return args.withList(
        base,
        existingId
          ? list.map((item) => (item.id === existingId ? optimistic : item))
          : [...list, optimistic]
      );
    });
    args.onOptimistic?.();
    try {
      const saved = await args.saveRemote(input, existingId);
      deps.applyLocal((prev) =>
        args.withList(
          prev,
          args
            .listOf(prev)
            .map((item) => (item.id === tempId ? saved : item))
        )
      );
      deps.showToast(
        typeof args.savedMessage === 'function'
          ? args.savedMessage(existingId)
          : args.savedMessage
      );
      args.onSaved?.();
      return true;
    } catch (err) {
      if ((args.rollback ?? 'restore') === 'restore') {
        // Roll back: restore the previous object on edit, remove only
        // brand-new optimistic items.
        deps.applyLocal((prev) =>
          args.withList(
            prev,
            previous
              ? args
                  .listOf(prev)
                  .map((item) => (item.id === tempId ? previous : item))
              : args.listOf(prev).filter((item) => item.id !== tempId)
          )
        );
      }
      void deps.refreshData(true);
      deps.showToast(
        args.errorMessage
          ? args.errorMessage(err)
          : saveErrorMessage(err, 'Não foi possível salvar. Tente de novo.'),
        'error'
      );
      if (args.rethrow) {
        throw err;
      }
      return false;
    }
  };
}

export interface DeleteWithUndoArgs<T extends { id: string }> {
  item: T | undefined;
  excludedMessage: string;
  restoredMessage: string;
  removeLocal: () => void;
  addLocal: (item: T) => void;
  deleteRemote: (id: string) => Promise<void>;
  recreateRemote: (item: T) => Promise<T>;
}

export function makeDeleteItemWithUndo(deps: OptimisticDeps) {
  return function deleteItemWithUndo<T extends { id: string }>(
    args: DeleteWithUndoArgs<T>
  ) {
    const { item } = args;
    if (!item) return;
    if (deps.guardTempItem(item.id) || !deps.beginInFlight(`delete:${item.id}`))
      return;
    args.removeLocal();
    let deleted = false;
    const deletion = (async () => {
      try {
        await args.deleteRemote(item.id);
        deleted = true;
      } catch (err) {
        deps.showToast(
          saveErrorMessage(err, 'Não foi possível excluir. Tente de novo.'),
          'error'
        );
        void deps.refreshData(true);
      } finally {
        deps.endInFlight(`delete:${item.id}`);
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
        deps.showToast(args.restoredMessage);
      } catch (err) {
        args.removeLocal();
        deps.showToast(
          saveErrorMessage(
            err,
            'Não foi possível restaurar. Confira a lista e recrie se precisar.'
          ),
          'error'
        );
        void deps.refreshData(true);
      }
    };
    deps.showToast(args.excludedMessage, 'success', {
      label: 'Desfazer',
      onClick: () => void restore(),
    });
  };
}

/**
 * Excluir de uma coleção simples (assinatura/orçamento/meta) com
 * Desfazer recriando pelo save: remove/adiciona local sem duplicar.
 */
export function makeDeleteFromListWithUndo(deps: OptimisticDeps) {
  const deleteItemWithUndo = makeDeleteItemWithUndo(deps);
  return function deleteFromListWithUndo<T extends { id: string }>(args: {
    item: T | undefined;
    excludedMessage: string;
    restoredMessage: string;
    listOf: (state: LumenState) => T[];
    withList: (state: LumenState, list: T[]) => LumenState;
    deleteRemote: (id: string) => Promise<void>;
    recreateRemote: (item: T) => Promise<T>;
  }) {
    const { item } = args;
    deleteItemWithUndo({
      item,
      excludedMessage: args.excludedMessage,
      restoredMessage: args.restoredMessage,
      removeLocal: () =>
        deps.applyLocal((prev) =>
          args.withList(
            prev,
            args.listOf(prev).filter((x) => x.id !== item?.id)
          )
        ),
      addLocal: (entry) =>
        deps.applyLocal((prev) =>
          args.listOf(prev).some((x) => x.id === entry.id)
            ? prev
            : args.withList(prev, [...args.listOf(prev), entry])
        ),
      deleteRemote: args.deleteRemote,
      recreateRemote: args.recreateRemote,
    });
  };
}
