import { Button, IconButton } from '../ui/Button';
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  Clock,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { LumenState } from '../../data/lumenRepository';
import type { Account, Transaction } from '../../types/lumen';
import { ErrorBoundary } from '../ErrorBoundary';
import {
  formatBRL,
  formatCentsToInput,
  getTodayISO,
} from '../../utils/formatters';
import { allCategoryNames } from '../../utils/categories';
import { groupTransactionsByDay } from '../../utils/transactionGroups';
import {
  applyTransactionFilters,
  buildTransactionsCsv,
  buildTransactionsPdf,
  DEFAULT_TRANSACTION_FILTERS,
  isIncompleteInstallment,
  pageSlice,
  parsePersistedTransactionFilters,
  pendingDueBadge,
  planBulkAction,
  serializeTransactionFilters,
  TRANSACTION_FILTERS_STORAGE_KEY,
  TRANSACTIONS_PAGE_SIZE,
  type BulkAction,
  type TransactionFilterMode,
  type TransactionListFilters,
  type TransactionPeriod,
} from '../../utils/transactionsList';
import { categoryColorStyle, categoryIcon } from '../categoryIcons';
import {
  installmentGroupSize,
  type InstallmentScope,
} from '../../utils/installments';
import { TransactionsToolbar } from './transactions/TransactionsToolbar';
import { BulkSelectionBar } from './transactions/BulkSelectionBar';
import { BulkActionDialog } from './transactions/BulkActionDialog';
import { DeleteInstallmentScopeDialog } from './transactions/DeleteInstallmentScopeDialog';

// Modal pesado (parser de extrato): só baixa ao abrir a importação.
// O chunk fica no precache do PWA, então abrir offline continua ok;
// só o pdfjs (escolha de PDF) é sob demanda de verdade.
const StatementImportModal = lazy(() =>
  import('../StatementImportModal').then((m) => ({
    default: m.StatementImportModal,
  }))
);

interface TransactionsViewProps {
  state: LumenState;
  selectedMonth: string;
  categoryFilter: string;
  /** Pedido externo para abrir já filtrada (aviso de pendentes vencidos). */
  filterRequest?: { mode: 'pending' | 'income' | 'expense'; nonce: number } | null;
  privacyHidden: boolean;
  onCategoryFilterChange: (cat: string) => void;
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onTogglePaid: (id: string) => void;
  onToggleReconciled?: (id: string) => void;
  onDeleteTransaction: (id: string, scope?: InstallmentScope) => void;
  onBulkAction?: (
    ids: string[],
    action: BulkAction,
    category?: string
  ) => Promise<void>;
  onImportTransactions: (
    inputs: Array<Omit<Transaction, 'id'>>
  ) => Promise<number>;
  onAdjustAccountBalance: (
    acc: Account,
    targetBalanceCents: number,
    knownCurrentBalanceCents?: number
  ) => Promise<void>;
}

type FilterMode = TransactionFilterMode;

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  state,
  selectedMonth,
  categoryFilter,
  filterRequest,
  privacyHidden,
  onCategoryFilterChange,
  onAddTransaction,
  onEditTransaction,
  onTogglePaid,
  onToggleReconciled,
  onDeleteTransaction,
  onBulkAction,
  onImportTransactions,
  onAdjustAccountBalance,
}) => {
  // Filtros persistem no aparelho (busca, período, faixa, ordenação):
  // voltar à tela mantém o recorte; "Limpar filtros" zera.
  const [filters, setFilters] = useState<TransactionListFilters>(() => {
    try {
      return parsePersistedTransactionFilters(
        window.localStorage.getItem(TRANSACTION_FILTERS_STORAGE_KEY)
      );
    } catch {
      return { ...DEFAULT_TRANSACTION_FILTERS };
    }
  });
  const query = filters.query;
  const filterMode = filters.mode;
  const accountFilter = filters.account;
  const setQuery = (value: string) =>
    setFilters((prev) => ({ ...prev, query: value }));
  const setFilterMode = (value: FilterMode) =>
    setFilters((prev) => ({ ...prev, mode: value }));
  const setAccountFilter = (value: string) =>
    setFilters((prev) => ({ ...prev, account: value }));
  const setPeriod = (value: TransactionPeriod) =>
    setFilters((prev) => ({ ...prev, period: value }));
  const [minAmountInput, setMinAmountInput] = useState(
    filters.minAmountCents !== null
      ? formatCentsToInput(filters.minAmountCents)
      : ''
  );
  const [maxAmountInput, setMaxAmountInput] = useState(
    filters.maxAmountCents !== null
      ? formatCentsToInput(filters.maxAmountCents)
      : ''
  );
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    new Set()
  );
  const [bulkDialog, setBulkDialog] = useState<BulkAction | null>(null);
  const [bulkCategory, setBulkCategory] = useState('');
  useEffect(() => {
    try {
      window.localStorage.setItem(
        TRANSACTION_FILTERS_STORAGE_KEY,
        serializeTransactionFilters(filters)
      );
    } catch {
      // Sem storage (modo privado): filtros valem só na sessão.
    }
  }, [filters]);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState<boolean>(
    categoryFilter !== 'all'
  );
  const [importOpen, setImportOpen] = useState(false);
  const [deleteScopeTx, setDeleteScopeTx] = useState<Transaction | null>(
    null
  );
  const [visibleCount, setVisibleCount] = useState(TRANSACTIONS_PAGE_SIZE);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuTriggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Paginação volta ao início quando o recorte muda.
  useEffect(() => {
    setVisibleCount(TRANSACTIONS_PAGE_SIZE);
    setOpenMenuId(null);
  }, [filters, categoryFilter, selectedMonth]);

  // Menu "⋯" (padrão menu do APG): abrir leva o foco ao primeiro
  // item, setas/Home/End navegam, Escape/Tab fecham devolvendo o
  // foco ao botão "⋯" da linha; clique fora fecha pelo backdrop.
  useEffect(() => {
    if (!openMenuId) return;
    menuRef.current
      ?.querySelector<HTMLElement>('[role="menuitem"]')
      ?.focus();
  }, [openMenuId]);

  const closeRowMenu = (txId: string, returnFocus = true) => {
    setOpenMenuId(null);
    if (returnFocus) menuTriggerRefs.current.get(txId)?.focus();
  };

  const handleRowMenuKeyDown = (
    event: React.KeyboardEvent,
    txId: string
  ) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ??
        []
    );
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeRowMenu(txId);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  // Pedido externo de filtro: vencidos abre em Pendentes vendo todos os
  // meses (senão um vencido de mês passado ficaria escondido); receitas/
  // despesas do dashboard abrem filtradas no mês selecionado.
  useEffect(() => {
    if (!filterRequest) return;
    setFilters((prev) => ({
      ...prev,
      mode: filterRequest.mode,
      period: filterRequest.mode === 'pending' ? 'all' : 'month',
      query: '',
    }));
  }, [filterRequest]);

  const todayISO = getTodayISO();
  const filtered = useMemo(
    () =>
      applyTransactionFilters(state.transactions, filters, {
        selectedMonth,
        todayISO,
        categoryFilter,
        extraText: (tx) => {
          // Compra de cartão não casa busca pela conta antiga gravada.
          const card = tx.cardId
            ? state.cards.find((c) => c.id === tx.cardId)
            : undefined;
          if (card) return `${card.issuer} ${card.name}`;
          const acc = state.accounts.find((a) => a.id === tx.accountId);
          return `${acc?.institution ?? ''} ${acc?.name ?? ''}`;
        },
      }),
    [state.transactions, state.accounts, state.cards, filters, selectedMonth, todayISO, categoryFilter]
  );

  const visible = useMemo(
    () => pageSlice(filtered, visibleCount),
    [filtered, visibleCount]
  );

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let transfer = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amountCents;
      if (tx.type === 'expense') expense += tx.amountCents;
      if (tx.type === 'transfer') transfer += tx.amountCents;
    }
    return { income, expense, transfer, net: income - expense };
  }, [filtered]);

  const dayGroups = useMemo(
    () => groupTransactionsByDay(visible),
    [visible]
  );
  const visibleIndexById = useMemo(
    () => new Map(visible.map((tx, index) => [tx.id, index])),
    [visible]
  );

  const secondaryFilterCount =
    (categoryFilter !== 'all' ? 1 : 0) +
    (accountFilter !== 'all' ? 1 : 0) +
    (filters.minAmountCents !== null || filters.maxAmountCents !== null
      ? 1
      : 0) +
    (filters.sort !== 'date-desc' ? 1 : 0) +
    (filters.reconciled !== 'all' ? 1 : 0) +
    (filters.period === 'custom' &&
    (filters.customFrom || filters.customTo)
      ? 1
      : 0);
  const hasAnyFilter =
    query.trim() !== '' ||
    filterMode !== 'all' ||
    secondaryFilterCount > 0 ||
    filters.period !== 'month';

  const accountFilterLabel =
    accountFilter === 'all'
      ? null
      : accountFilter.startsWith('card:')
        ? (() => {
            const card = state.cards.find(
              (c) => c.id === accountFilter.slice(5)
            );
            return card ? `${card.issuer} ${card.name}` : 'Cartão';
          })()
        : (() => {
            const acc = state.accounts.find((a) => a.id === accountFilter);
            return acc ? acc.institution : 'Conta';
          })();

  const clearFilters = () => {
    setFilters({ ...DEFAULT_TRANSACTION_FILTERS });
    setMinAmountInput('');
    setMaxAmountInput('');
    onCategoryFilterChange('all');
  };

  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const bulkPlan = bulkDialog
    ? planBulkAction(state.transactions, selectedIds, bulkDialog)
    : null;

  const confirmBulkAction = async () => {
    if (!bulkDialog || !bulkPlan || bulkPlan.blockedReason || !onBulkAction) {
      return;
    }
    const action = bulkDialog;
    setBulkDialog(null);
    await onBulkAction(
      bulkPlan.targets.map((tx) => tx.id),
      action,
      action === 'recategorize' ? bulkCategory : undefined
    );
    setSelectedIds(new Set());
    setSelecting(false);
  };

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);

  const handleExportCsv = () => {
    // ";" + vírgula decimal + BOM: abre em colunas no Excel brasileiro.
    const blob = new Blob([buildTransactionsCsv(filtered)], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `lumen-transacoes-${filters.period === 'month' ? selectedMonth : filters.period}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const periodLabel =
      filters.period === 'month'
        ? `Transações de ${selectedMonth}`
        : filters.period === 'last30'
          ? 'Transações dos últimos 30 dias'
          : filters.period === 'custom'
            ? 'Transações do intervalo selecionado'
            : 'Transações (todos os meses)';
    const blob = new Blob(
      [buildTransactionsPdf(filtered, `Lumen — ${periodLabel}`) as BlobPart],
      { type: 'application/pdf' }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `lumen-transacoes-${filters.period === 'month' ? selectedMonth : filters.period}.pdf`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const originLabel = (tx: Transaction) => {
    const acc = state.accounts.find((a) => a.id === tx.accountId);
    const targetAcc = tx.targetAccountId
      ? state.accounts.find((a) => a.id === tx.targetAccountId)
      : undefined;
    const card = tx.cardId
      ? state.cards.find((c) => c.id === tx.cardId)
      : undefined;

    if (tx.type === 'transfer') {
      return `${acc?.institution ?? 'Origem'} → ${targetAcc?.institution ?? 'Destino'}`;
    }
    if (card) return `${card.issuer} ${card.name}`;
    return acc?.institution ?? 'Conta';
  };

  const statusLabel = (tx: Transaction) =>
    tx.status === 'paid'
      ? tx.cardId
        ? 'fatura paga'
        : 'efetivado'
      : tx.cardId
        ? 'na fatura'
        : 'pendente';

  /** Menu "⋯" da linha: editar, alternar situação e excluir. */
  const renderRowMenu = (tx: Transaction, openUp: boolean) => {
    const open = openMenuId === tx.id;
    const itemClass =
      'flex w-full min-h-[44px] items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-surface-muted-hover hover:bg-surface-subtle-hover';
    return (
      <div className="relative shrink-0 self-center">
        <IconButton
          type="button"
          ref={(el) => {
            if (el) menuTriggerRefs.current.set(tx.id, el);
            else menuTriggerRefs.current.delete(tx.id);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? `tx-menu-${tx.id}` : undefined}
          aria-label={`Mais ações para ${tx.title}`}
          onClick={() => (open ? closeRowMenu(tx.id) : setOpenMenuId(tx.id))}
          onKeyDown={(event) => {
            if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              setOpenMenuId(tx.id);
            }
          }}
          className="text-ink-muted hover:text-ink-hover hover:bg-surface-muted-hover"
        >
          <MoreVertical className="h-5 w-5" aria-hidden="true" />
        </IconButton>
        {open && (
          <>
            <div
              aria-hidden="true"
              onClick={() => closeRowMenu(tx.id, false)}
              className="fixed inset-0 z-10 cursor-default"
            />
            <div
              ref={menuRef}
              id={`tx-menu-${tx.id}`}
              role="menu"
              aria-label={`Ações para ${tx.title}`}
              onKeyDown={(event) => handleRowMenuKeyDown(event, tx.id)}
              className={`absolute right-0 z-20 w-56 overflow-hidden rounded-card border border-border bg-card py-1.5 shadow-raised shadow-elevation/10 ${
                openUp ? 'bottom-full mb-1' : 'top-full mt-1'
              }`}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  onEditTransaction(tx);
                }}
                className={`${itemClass} text-ink-strong`}
              >
                <Pencil className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                Editar
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  onTogglePaid(tx.id);
                }}
                className={`${itemClass} text-ink-strong`}
              >
                {tx.status === 'paid' ? (
                  <Clock className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4 text-success-text" aria-hidden="true" />
                )}
                {tx.status === 'paid'
                  ? 'Marcar como pendente'
                  : 'Marcar como paga'}
              </button>
              {onToggleReconciled && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuId(null);
                    onToggleReconciled(tx.id);
                  }}
                  className={`${itemClass} text-ink-strong`}
                >
                  <BadgeCheck
                    className={`h-4 w-4 ${tx.reconciledAt ? 'text-success-text' : 'text-ink-muted'}`}
                    aria-hidden="true"
                  />
                  {tx.reconciledAt
                    ? 'Desmarcar conferido'
                    : 'Conferido com o extrato'}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  if (installmentGroupSize(state.transactions, tx) > 1) {
                    setDeleteScopeTx(tx);
                  } else {
                    onDeleteTransaction(tx.id);
                  }
                }}
                className={`${itemClass} text-danger-text hover:bg-danger-tint-hover focus-visible:bg-danger-tint-hover`}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Excluir
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6 w-full max-w-5xl mx-auto">
      <TransactionsToolbar
        state={state}
        query={query}
        onQueryChange={setQuery}
        filterMode={filterMode}
        onFilterModeChange={setFilterMode}
        filters={filters}
        setFilters={setFilters}
        onPeriodChange={setPeriod}
        categoryFilter={categoryFilter}
        onCategoryFilterChange={onCategoryFilterChange}
        accountFilter={accountFilter}
        onAccountFilterChange={setAccountFilter}
        accountFilterLabel={accountFilterLabel}
        secondaryFilterCount={secondaryFilterCount}
        hasAnyFilter={hasAnyFilter}
        moreFiltersOpen={moreFiltersOpen}
        setMoreFiltersOpen={setMoreFiltersOpen}
        minAmountInput={minAmountInput}
        setMinAmountInput={setMinAmountInput}
        maxAmountInput={maxAmountInput}
        setMaxAmountInput={setMaxAmountInput}
        clearFilters={clearFilters}
        filteredCount={filtered.length}
        totals={totals}
        mask={mask}
        selecting={selecting}
        showBulkSelect={Boolean(onBulkAction)}
        onToggleSelecting={() => {
          setSelecting((v) => !v);
          setSelectedIds(new Set());
        }}
        onOpenImport={() => setImportOpen(true)}
        onExportCsv={handleExportCsv}
        onExportPdf={handleExportPdf}
        onAddTransaction={onAddTransaction}
      />

      {selecting && onBulkAction && (
        <BulkSelectionBar
          selectedCount={selectedIds.size}
          selectedTotalCents={state.transactions
            .filter((tx) => selectedIds.has(tx.id))
            .reduce((sum, tx) => sum + tx.amountCents, 0)}
          mask={mask}
          onSelectVisible={() =>
            setSelectedIds(new Set(visible.map((tx) => tx.id)))
          }
          onOpenBulkDialog={(action) => {
            if (action === 'recategorize') {
              setBulkCategory(allCategoryNames(state.categories)[0] ?? '');
            }
            setBulkDialog(action);
          }}
        />
      )}

      {/* Lista agrupada por dia */}
      <div className="lumen-card rounded-panel bg-card shadow-card overflow-hidden">
        {filtered.length > 0 && (
          <p className="border-b border-border-subtle px-4 sm:px-5 py-2.5 text-xs text-ink-muted">
            <span className="font-numbers font-semibold text-ink-strong">
              {filtered.length}
            </span>{' '}
            {filtered.length === 1 ? 'transação' : 'transações'}
            {hasAnyFilter ? ' neste recorte' : ''}
            {visible.length < filtered.length && (
              <>
                {' '}
                · mostrando{' '}
                <span className="font-numbers font-semibold text-ink-strong">
                  {visible.length}
                </span>
              </>
            )}
          </p>
        )}
        {filtered.length === 0 ? (
          <div className="py-12 sm:py-14 px-6 text-center">
            <p className="break-words text-sm font-semibold text-ink-strong">
              {query.trim()
                ? `Nenhuma transação para “${query.trim()}”.`
                : hasAnyFilter
                  ? 'Nenhuma transação neste recorte.'
                  : 'Nenhuma despesa ou receita por aqui ainda.'}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {hasAnyFilter
                ? 'Confira a busca e os filtros, ou registre um novo lançamento.'
                : 'Registre a primeira receita, despesa, compra no cartão ou transferência.'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                onClick={onAddTransaction}
                
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova transação</span>
              </Button>
              {hasAnyFilter && (
                <Button variant="secondary"
                  type="button"
                  onClick={clearFilters}
                  className="text-ink-secondary"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Limpar filtros</span>
                </Button>
              )}
            </div>
          </div>
        ) : (
          dayGroups.map((group, groupIndex) => (
            <section
              key={group.date}
              aria-label={group.label}
              className={groupIndex > 0 ? 'border-t border-border-subtle' : undefined}
            >
              <div className="flex items-baseline justify-between gap-3 px-4 sm:px-5 pt-4 pb-1.5">
                <h2 className="text-[13px] sm:text-sm font-bold text-ink-secondary">
                  {group.label}
                </h2>
                <span
                  className={`font-numbers text-xs sm:text-[13px] font-semibold whitespace-nowrap ${
                    group.totalCents > 0
                      ? 'text-income-text'
                      : group.totalCents < 0
                        ? 'text-expense-text'
                        : 'text-ink-faint'
                  }`}
                >
                  {mask(formatBRL(group.totalCents, true))}
                </span>
              </div>

              <ul className="divide-y divide-border-faint pb-2">
                {group.transactions.map((tx) => {
                  const CategoryIcon = categoryIcon(tx.category, state.categories);
                  const dueBadge = pendingDueBadge(tx, todayISO);
                  const visibleIndex = visibleIndexById.get(tx.id) ?? 0;
                  return (
                    <li
                      key={tx.id}
                      onClick={(e) => {
                        if (selecting) {
                          if ((e.target as HTMLElement).closest('button, input')) return;
                          toggleSelected(tx.id);
                          return;
                        }
                        // Toque na linha abre a edição; botões internos
                        // (chip, menu) cuidam das próprias ações.
                        if ((e.target as HTMLElement).closest('button')) return;
                        onEditTransaction(tx);
                      }}
                      className="group relative px-4 sm:px-5 py-3 transition-colors hover:bg-surface-subtle/80 cursor-pointer"
                    >
                      <div className="flex items-start gap-3">
                        {selecting && (
                          <label className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center">
                            <input
                              type="checkbox"
                              aria-label={`Selecionar ${tx.title}`}
                              checked={selectedIds.has(tx.id)}
                              onChange={() => toggleSelected(tx.id)}
                              className="h-5 w-5 rounded border-border accent-accent-border"
                            />
                          </label>
                        )}
                        <span
                          className="lumen-cat-icon mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                          style={categoryColorStyle(tx.category)}
                          aria-hidden="true"
                        >
                          <CategoryIcon className="h-5 w-5" />
                        </span>

                        <div className="min-w-0 flex-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            aria-label={`Editar ${tx.title}`}
                            className="block max-w-full break-words text-left text-sm font-semibold text-ink cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring rounded"
                          >
                            {tx.title}
                            {tx.installmentTotal && (
                              <span className="ml-1.5 font-numbers text-xs font-normal text-ink-muted">
                                · {tx.installmentCurrent ?? 1}/{tx.installmentTotal}
                              </span>
                            )}
                          </button>
                          <p className="mt-0.5 break-words text-xs text-ink-muted">
                            {tx.category} · {originLabel(tx)}
                          </p>
                          {dueBadge && (
                            <span
                              className={`mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${
                                dueBadge.kind === 'overdue'
                                  ? 'border-danger-border bg-danger-tint text-danger-text'
                                  : 'border-accent-border-softer bg-accent-tint text-accent-text-deep'
                              }`}
                            >
                              {dueBadge.kind === 'overdue' ? (
                                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {dueBadge.label}
                            </span>
                          )}
                          {isIncompleteInstallment(tx) && (
                            <span className="mt-1.5 ml-1 inline-flex items-center gap-1 rounded-full border border-accent-border-softer bg-accent-tint px-2 py-0.5 text-xs font-semibold text-accent-text-deep">
                              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                              Parcelas ausentes: registro antigo sem as
                              outras parcelas
                            </span>
                          )}
                          {tx.splitGroupId && (
                            <span className="mt-1.5 ml-1 inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-ink-muted">
                              Dividido em categorias
                            </span>
                          )}
                          {tx.reconciledAt && (
                            <span className="mt-1.5 ml-1 inline-flex items-center gap-1 rounded-full border border-success-border bg-success-tint px-2 py-0.5 text-xs font-semibold text-success-text">
                              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Conferido
                            </span>
                          )}
                        </div>

                        {renderRowMenu(
                          tx,
                          visibleIndex >= visible.length - 2 && visible.length > 4
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-[52px]">
                          <p
                            className={`font-numbers text-sm sm:text-[15px] font-bold whitespace-nowrap ${
                              tx.type === 'income'
                                ? 'text-income-text'
                                : tx.type === 'transfer'
                                  ? 'text-accent-text'
                                  : 'text-expense-text'
                            }`}
                          >
                            {mask(
                              formatBRL(
                                tx.type === 'income'
                                  ? tx.amountCents
                                  : -tx.amountCents,
                                true
                              )
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={() => onTogglePaid(tx.id)}
                            aria-label={`${tx.title}: ${statusLabel(tx)}. ${
                              tx.status === 'paid'
                                ? 'Marcar como pendente'
                                : 'Marcar como paga'
                            }`}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
                              tx.status === 'paid'
                                ? 'border-success-border bg-success-tint text-success-text hover:bg-success-tint-strong-hover'
                                : 'border-accent-border-softer bg-accent-tint text-accent-text-deep hover:bg-accent-tint-strong'
                            }`}
                          >
                            {tx.status === 'paid' ? (
                              <Check className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Clock className="h-4 w-4" aria-hidden="true" />
                            )}
                            {statusLabel(tx)}
                          </button>
                        </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {filtered.length > visible.length && (
          <div className="border-t border-border-subtle px-4 sm:px-5 py-4 text-center">
            <Button variant="secondary" size="md"
              type="button"
              onClick={() =>
                setVisibleCount((count) => count + TRANSACTIONS_PAGE_SIZE)
              }
              className="text-ink-strong"
            >
              Carregar mais
            </Button>
            <p className="mt-2 text-xs text-ink-muted" aria-live="polite">
              Mostrando{' '}
              <span className="font-numbers">{visible.length}</span> de{' '}
              <span className="font-numbers">{filtered.length}</span>{' '}
              transações
            </p>
          </div>
        )}
      </div>

      {bulkDialog && bulkPlan && (
        <BulkActionDialog
          bulkDialog={bulkDialog}
          bulkPlan={bulkPlan}
          selectedCount={selectedIds.size}
          bulkCategory={bulkCategory}
          setBulkCategory={setBulkCategory}
          categoryNames={allCategoryNames(state.categories)}
          mask={mask}
          onCancel={() => setBulkDialog(null)}
          onConfirm={confirmBulkAction}
        />
      )}

      {deleteScopeTx && (
        <DeleteInstallmentScopeDialog
          transaction={deleteScopeTx}
          groupSize={installmentGroupSize(state.transactions, deleteScopeTx)}
          onCancel={() => setDeleteScopeTx(null)}
          onDelete={(scope) => {
            const id = deleteScopeTx.id;
            setDeleteScopeTx(null);
            onDeleteTransaction(id, scope);
          }}
        />
      )}

      {importOpen && (
        // Importação protegida: erro no modal não trava a tela de
        // transações; "Fechar" sai e "Tentar novamente" reabre limpo.
        <ErrorBoundary
          variant="modal"
          label="importação de extrato"
          title="Algo deu errado na importação"
          secondaryLabel="Fechar"
          onSecondaryAction={() => setImportOpen(false)}
        >
          <Suspense fallback={null}>
            <StatementImportModal
              accounts={state.accounts}
              cards={state.cards}
              customCategories={state.categories}
              existingTransactions={state.transactions}
              onClose={() => setImportOpen(false)}
              onImport={onImportTransactions}
              onAdjustAccountBalance={onAdjustAccountBalance}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
};
