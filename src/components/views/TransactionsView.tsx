import { Button, IconButton, Chip } from '../ui/Button';
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  ChevronDown,
  Clock,
  Download,
  FileUp,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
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
  parseBRLInputToCents,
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
  type TransactionSort,
} from '../../utils/transactionsList';
import { categoryColorStyle, categoryIcon } from '../categoryIcons';
import { ModalPortal } from '../ModalPortal';
import { useModalA11y } from '../useModalA11y';
import {
  installmentGroupSize,
  type InstallmentScope,
} from '../../utils/installments';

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

const FILTER_TABS: Array<{ id: FilterMode; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'income', label: 'Receitas' },
  { id: 'expense', label: 'Despesas' },
  { id: 'card', label: 'Cartão' },
  { id: 'transfer', label: 'Transferências' },
  { id: 'pending', label: 'Pendentes' },
];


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
  const bulkDialogRef = useModalA11y<HTMLDivElement>(
    Boolean(bulkDialog),
    () => setBulkDialog(null)
  );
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
  const deleteScopeRef = useModalA11y<HTMLDivElement>(
    Boolean(deleteScopeTx),
    () => setDeleteScopeTx(null)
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
      {/* Toolbar + resumo compacto */}
      <div className="lumen-card rounded-panel bg-card shadow-card p-3.5 sm:p-card-md flex flex-col gap-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative w-full md:max-w-sm">
            <Search
              className="h-4 w-4 text-ink-faint absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nome, categoria ou valor"
              aria-label="Buscar transação por nome, categoria ou valor"
              className="w-full min-h-[48px] rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 shrink-0">
            <Button variant="tint"
              type="button"
              onClick={() => setImportOpen(true)}
              className="text-ink-strong shrink-0"
            >
              <FileUp className="h-3.5 w-3.5 text-accent-text-strong" aria-hidden="true" />
              <span>Importar extrato</span>
            </Button>
            <Button variant="secondary"
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="sm:px-3.5 text-ink-strong shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
              <span>Exportar CSV</span>
            </Button>
            <Button variant="secondary"
              type="button"
              onClick={handleExportPdf}
              disabled={filtered.length === 0}
              className="sm:px-3.5 text-ink-strong shrink-0"
            >
              <Download className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
              <span>Exportar PDF</span>
            </Button>
            {onBulkAction && (
              <Button variant="secondary"
                type="button"
                aria-pressed={selecting}
                onClick={() => {
                  setSelecting((v) => !v);
                  setSelectedIds(new Set());
                }}
                className="sm:px-3.5 text-ink-strong shrink-0"
              >
                <Check className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
                <span>{selecting ? 'Cancelar seleção' : 'Selecionar'}</span>
              </Button>
            )}
            <Button
              type="button"
              onClick={onAddTransaction}
              className="sm:px-3.5 shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova transação</span>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5"
            role="group"
            aria-label="Filtrar por tipo"
          >
            {FILTER_TABS.map((tab) => (
              <Chip
                key={tab.id}
                type="button"
                selected={filterMode === tab.id}
                aria-pressed={filterMode === tab.id}
                onClick={() => setFilterMode(tab.id)}
              >
                {tab.label}
              </Chip>
            ))}
          </div>

          <Chip
            tone="outline"
            selected={secondaryFilterCount > 0}
            type="button"
            aria-expanded={moreFiltersOpen}
            aria-controls="transactions-more-filters"
            aria-label={
              secondaryFilterCount > 0
                ? `Mais filtros, ${secondaryFilterCount} ativo${secondaryFilterCount > 1 ? 's' : ''}`
                : 'Mais filtros'
            }
            onClick={() => setMoreFiltersOpen((v) => !v)}
            className={`relative ml-auto inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
              secondaryFilterCount > 0
                ? 'border-accent-border-softer bg-accent-tint text-accent-text-deep'
                : 'border-border text-ink-muted hover:bg-surface-subtle-hover hover:text-ink-hover'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Mais filtros</span>
            {secondaryFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 font-numbers text-xs font-bold text-on-accent">
                {secondaryFilterCount}
              </span>
            )}
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${moreFiltersOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </Chip>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex max-w-full overflow-x-auto no-scrollbar rounded-full bg-surface-muted p-1"
            role="group"
            aria-label="Período das transações"
          >
            {(
              [
                ['month', 'Este mês'],
                ['last30', 'Últimos 30 dias'],
                ['custom', 'Intervalo'],
                ['all', 'Todos'],
              ] as Array<[TransactionPeriod, string]>
            ).map(([period, label]) => (
              <Chip
                key={period}
                tone="segment"
                selected={filters.period === period}
                type="button"
                aria-pressed={filters.period === period}
                onClick={() => {
                  setPeriod(period);
                  if (period === 'custom') setMoreFiltersOpen(true);
                }}
              >
                {label}
              </Chip>
            ))}
          </div>

          {categoryFilter !== 'all' && (
            <Chip
              tone="tint"
              type="button"
              onClick={() => onCategoryFilterChange('all')}
              aria-label={`Remover filtro de categoria ${categoryFilter}`}
              className="max-w-full"
            >
              <span className="min-w-0 break-words text-left">{categoryFilter}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Chip>
          )}
          {accountFilterLabel && (
            <Chip
              tone="tint"
              type="button"
              onClick={() => setAccountFilter('all')}
              aria-label={`Remover filtro de conta ${accountFilterLabel}`}
              className="max-w-full"
            >
              <span className="min-w-0 break-words text-left">{accountFilterLabel}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Chip>
          )}
          {(filters.minAmountCents !== null ||
            filters.maxAmountCents !== null) && (
            <Chip
              tone="tint"
              type="button"
              onClick={() => {
                setFilters((prev) => ({
                  ...prev,
                  minAmountCents: null,
                  maxAmountCents: null,
                }));
                setMinAmountInput('');
                setMaxAmountInput('');
              }}
              aria-label="Remover filtro de faixa de valor"
              className="max-w-full"
            >
              <span className="min-w-0 break-words text-left">
                {filters.minAmountCents !== null &&
                  `a partir de ${mask(formatBRL(filters.minAmountCents))}`}
                {filters.minAmountCents !== null &&
                  filters.maxAmountCents !== null &&
                  ' · '}
                {filters.maxAmountCents !== null &&
                  `até ${mask(formatBRL(filters.maxAmountCents))}`}
              </span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Chip>
          )}
          {filters.reconciled !== 'all' && (
            <Chip
              tone="tint"
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, reconciled: 'all' }))
              }
              aria-label="Remover filtro de conferência"
              className="max-w-full"
            >
              <span className="min-w-0 break-words text-left">
                {filters.reconciled === 'yes'
                  ? 'Conferidos com o extrato'
                  : 'Não conferidos'}
              </span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Chip>
          )}
          {filters.sort !== 'date-desc' && (
            <Chip
              tone="tint"
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, sort: 'date-desc' }))
              }
              aria-label="Remover ordenação por valor"
              className="max-w-full"
            >
              <span className="min-w-0 break-words text-left">
                {filters.sort === 'amount-desc'
                  ? 'Maior valor primeiro'
                  : filters.sort === 'amount-asc'
                    ? 'Menor valor primeiro'
                    : 'Data mais antiga primeiro'}
              </span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Chip>
          )}
        </div>

        {moreFiltersOpen && (
          <div
            id="transactions-more-filters"
            className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 rounded-card bg-surface-subtle border border-border-subtle p-2.5"
          >
            <select
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value)}
              aria-label="Filtrar por categoria"
              className="w-full sm:w-auto min-h-[44px] rounded-control border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            >
              <option value="all">Todas as categorias</option>
              {allCategoryNames(state.categories).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              aria-label="Filtrar por conta ou cartão"
              className="w-full sm:w-auto min-h-[44px] rounded-control border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            >
              <option value="all">Todas contas e cartões</option>
              {state.accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.institution} · {acc.name}
                </option>
              ))}
              {state.cards.map((c) => (
                <option key={c.id} value={`card:${c.id}`}>
                  Cartão {c.issuer} {c.name}
                </option>
              ))}
            </select>

            {filters.period === 'custom' && (
              <>
                <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-muted">
                  De
                  <input
                    type="date"
                    enterKeyHint="next"
                    aria-label="Data inicial do intervalo"
                    value={filters.customFrom}
                    max={filters.customTo || undefined}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        customFrom: e.target.value,
                      }))
                    }
                    className="min-h-[44px] rounded-control border border-border bg-card px-2.5 py-1.5 text-xs font-numbers text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                  />
                </label>
                <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-muted">
                  Até
                  <input
                    type="date"
                    enterKeyHint="done"
                    aria-label="Data final do intervalo"
                    value={filters.customTo}
                    min={filters.customFrom || undefined}
                    onChange={(e) =>
                      setFilters((prev) => ({
                        ...prev,
                        customTo: e.target.value,
                      }))
                    }
                    className="min-h-[44px] rounded-control border border-border bg-card px-2.5 py-1.5 text-xs font-numbers text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                  />
                </label>
              </>
            )}

            <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-muted">
              Valor de
              <input
                type="text"
                enterKeyHint="next"
                inputMode="decimal"
                aria-label="Valor mínimo"
                placeholder="0,00"
                value={minAmountInput}
                onChange={(e) => {
                  setMinAmountInput(e.target.value);
                  setFilters((prev) => ({
                    ...prev,
                    minAmountCents: e.target.value.trim()
                      ? parseBRLInputToCents(e.target.value)
                      : null,
                  }));
                }}
                className="min-h-[44px] w-24 rounded-control border border-border bg-card px-2.5 py-1.5 text-xs font-numbers text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </label>
            <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-muted">
              até
              <input
                type="text"
                enterKeyHint="done"
                inputMode="decimal"
                aria-label="Valor máximo"
                placeholder="sem limite"
                value={maxAmountInput}
                onChange={(e) => {
                  setMaxAmountInput(e.target.value);
                  setFilters((prev) => ({
                    ...prev,
                    maxAmountCents: e.target.value.trim()
                      ? parseBRLInputToCents(e.target.value)
                      : null,
                  }));
                }}
                className="min-h-[44px] w-24 rounded-control border border-border bg-card px-2.5 py-1.5 text-xs font-numbers text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </label>

            <select
              value={filters.reconciled}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  reconciled: e.target.value as TransactionListFilters['reconciled'],
                }))
              }
              aria-label="Filtrar por conferência com o extrato"
              className="w-full sm:w-auto min-h-[44px] rounded-control border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            >
              <option value="all">Conferidos e não conferidos</option>
              <option value="yes">Conferidos com o extrato</option>
              <option value="no">Não conferidos</option>
            </select>

            <select
              value={filters.sort}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  sort: e.target.value as TransactionSort,
                }))
              }
              aria-label="Ordenar transações"
              className="w-full sm:w-auto min-h-[44px] rounded-control border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            >
              <option value="date-desc">Mais recentes primeiro</option>
              <option value="date-asc">Mais antigas primeiro</option>
              <option value="amount-desc">Maior valor primeiro</option>
              <option value="amount-asc">Menor valor primeiro</option>
            </select>

            {hasAnyFilter && (
              <button
                type="button"
                onClick={clearFilters}
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1 rounded-control px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink-hover hover:bg-card-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring sm:ml-auto"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpar filtros</span>
              </button>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2.5 border-t border-border-subtle pt-3.5">
          <div className="min-w-0">
            <dt className="text-xs text-ink-muted">Receitas</dt>
            <dd className="mt-0.5 font-numbers text-sm sm:text-base font-bold text-income-text whitespace-nowrap">
              {mask(formatBRL(totals.income, true))}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-ink-muted">Despesas</dt>
            <dd className="mt-0.5 font-numbers text-sm sm:text-base font-bold text-expense-text whitespace-nowrap">
              {mask(formatBRL(-totals.expense))}
            </dd>
          </div>
          <div className="min-w-0 col-span-2 sm:col-span-1 flex items-baseline justify-between gap-3 sm:block sm:text-right">
            <dt className="text-xs text-ink-muted">
              Saldo{' '}
              <span className="font-numbers">({filtered.length} {filtered.length === 1 ? 'item' : 'itens'})</span>
            </dt>
            <dd
              className={`mt-0.5 font-numbers text-sm sm:text-base font-bold whitespace-nowrap ${
                totals.net > 0
                  ? 'text-income-text'
                  : totals.net < 0
                    ? 'text-expense-text'
                    : 'text-ink'
              }`}
            >
              {mask(formatBRL(totals.net, true))}
            </dd>
          </div>
        </dl>
        {totals.transfer > 0 && (
          <p className="text-xs text-ink-muted">
            Transferências de{' '}
            <span className="font-numbers font-semibold text-ink">
              {mask(formatBRL(totals.transfer))}
            </span>{' '}
            ficam fora dos totais de receitas e despesas.
          </p>
        )}
      </div>

      {selecting && onBulkAction && (
        <div className="lumen-card rounded-panel bg-card shadow-card p-3.5 flex flex-col gap-2.5">
          <p className="text-sm font-semibold text-ink" aria-live="polite">
            {selectedIds.size === 0
              ? 'Toque nos lançamentos para selecionar'
              : `${selectedIds.size} selecionado(s) · ${mask(
                  formatBRL(
                    state.transactions
                      .filter((tx) => selectedIds.has(tx.id))
                      .reduce((sum, tx) => sum + tx.amountCents, 0)
                  )
                )}`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" type="button"
              onClick={() =>
                setSelectedIds(new Set(visible.map((tx) => tx.id)))
              }
            >
              Selecionar visíveis
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedIds.size === 0}
              onClick={() => setBulkDialog('paid')}
            >
              Marcar pagas
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedIds.size === 0}
              onClick={() => setBulkDialog('pending')}
            >
              Marcar pendentes
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedIds.size === 0}
              onClick={() => {
                setBulkCategory(allCategoryNames(state.categories)[0] ?? '');
                setBulkDialog('recategorize');
              }}
            >
              Recategorizar
            </Button>
            <Button variant="secondary" type="button"
              disabled={selectedIds.size === 0}
              onClick={() => setBulkDialog('delete')}
              className="text-danger-text"
            >
              Excluir
            </Button>
          </div>
        </div>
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
        <ModalPortal>
          <div
            className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-action-title"
          >
            <div
              ref={bulkDialogRef}
              className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet"
            >
              <h2 id="bulk-action-title" className="text-base font-bold text-ink">
                {bulkDialog === 'delete'
                  ? 'Excluir lançamentos selecionados?'
                  : bulkDialog === 'recategorize'
                    ? 'Recategorizar selecionados'
                    : bulkDialog === 'paid'
                      ? 'Marcar como pagos?'
                      : 'Marcar como pendentes?'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                {selectedIds.size} lançamento(s), total de{' '}
                <span className="font-numbers font-semibold text-ink">
                  {mask(formatBRL(bulkPlan.totalCents))}
                </span>
                .
                {bulkDialog === 'delete' &&
                  ' Dá para desfazer logo depois.'}
              </p>
              {bulkPlan.blockedReason && (
                <p role="alert" className="mt-2 text-sm font-medium text-danger-text">
                  {bulkPlan.blockedReason}
                </p>
              )}
              {bulkDialog === 'recategorize' && !bulkPlan.blockedReason && (
                <select
                  aria-label="Nova categoria"
                  value={bulkCategory}
                  onChange={(e) => setBulkCategory(e.target.value)}
                  className="mt-3 min-h-[44px] w-full rounded-control border border-border bg-surface-subtle px-3 py-2 text-sm font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                >
                  {allCategoryNames(state.categories).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Button variant="secondary" size="md" type="button"
                  onClick={() => setBulkDialog(null)}
                >
                  Cancelar
                </Button>
                <Button size="md" type="button"
                  disabled={
                    Boolean(bulkPlan.blockedReason) ||
                    (bulkDialog === 'recategorize' && !bulkCategory)
                  }
                  onClick={() => void confirmBulkAction()}
                  className={bulkDialog === 'delete' ? 'bg-danger text-on-solid' : undefined}
                >
                  Confirmar
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {deleteScopeTx && (
        <ModalPortal>
          <div
            className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-scope-title"
          >
            <div
              ref={deleteScopeRef}
              className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet"
            >
              <h2
                id="delete-scope-title"
                className="text-base font-bold text-ink"
              >
                Excluir parcela {deleteScopeTx.installmentCurrent ?? 1}/
                {deleteScopeTx.installmentTotal} de {deleteScopeTx.title}?
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                Esta compra tem{' '}
                {installmentGroupSize(state.transactions, deleteScopeTx)}{' '}
                parcelas lançadas. Escolha o alcance — dá para desfazer
                logo depois.
              </p>
              <div className="mt-4 grid gap-2">
                {(
                  [
                    ['single', 'Só esta parcela'],
                    ['future', 'Esta e as futuras'],
                    ['all', 'Todas as parcelas'],
                  ] as Array<[InstallmentScope, string]>
                ).map(([scope, label]) => (
                  <Button
                    key={scope}
                    variant="secondary"
                    size="md"
                    type="button"
                    className="justify-start text-danger-text"
                    onClick={() => {
                      const id = deleteScopeTx.id;
                      setDeleteScopeTx(null);
                      onDeleteTransaction(id, scope);
                    }}
                  >
                    {label}
                  </Button>
                ))}
                <Button
                  variant="ghost"
                  size="md"
                  type="button"
                  onClick={() => setDeleteScopeTx(null)}
                >
                  Cancelar
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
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
