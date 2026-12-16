import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
import type { Account, Transaction, TransactionType } from '../../types/lumen';
import { ErrorBoundary } from '../ErrorBoundary';
import { formatBRL, getTodayISO } from '../../utils/formatters';
import { allCategoryNames } from '../../utils/categories';
import { groupTransactionsByDay } from '../../utils/transactionGroups';
import {
  buildTransactionsCsv,
  matchesTransactionSearch,
  pageSlice,
  pendingDueBadge,
  TRANSACTIONS_PAGE_SIZE,
} from '../../utils/transactionsList';
import { categoryColorStyle, categoryIcon } from '../categoryIcons';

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
  onDeleteTransaction: (id: string) => void;
  onImportTransactions: (
    inputs: Array<Omit<Transaction, 'id'>>
  ) => Promise<number>;
  onAdjustAccountBalance: (
    acc: Account,
    targetBalanceCents: number,
    knownCurrentBalanceCents?: number
  ) => Promise<void>;
}

type FilterMode = 'all' | TransactionType | 'card' | 'pending';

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
  onDeleteTransaction,
  onImportTransactions,
  onAdjustAccountBalance,
}) => {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [allMonths, setAllMonths] = useState<boolean>(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState<boolean>(
    categoryFilter !== 'all'
  );
  const [importOpen, setImportOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(TRANSACTIONS_PAGE_SIZE);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuTriggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Paginação volta ao início quando o recorte muda.
  useEffect(() => {
    setVisibleCount(TRANSACTIONS_PAGE_SIZE);
    setOpenMenuId(null);
  }, [query, filterMode, categoryFilter, accountFilter, allMonths, selectedMonth]);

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
    setFilterMode(filterRequest.mode);
    setAllMonths(filterRequest.mode === 'pending');
    setQuery('');
  }, [filterRequest]);

  // Ordenação separada do filtro: digitar na busca não reordena tudo.
  const sorted = useMemo(
    () => [...state.transactions].sort((a, b) => b.date.localeCompare(a.date)),
    [state.transactions]
  );

  const filtered = useMemo(
    () =>
      sorted.filter((tx) => {
        if (!allMonths && !tx.date.startsWith(selectedMonth)) return false;
        if (filterMode === 'pending' && tx.status === 'paid') return false;
        if (filterMode === 'card' && !tx.cardId) return false;
        if (
          filterMode !== 'all' &&
          filterMode !== 'pending' &&
          filterMode !== 'card' &&
          tx.type !== filterMode
        ) {
          return false;
        }
        if (categoryFilter !== 'all' && tx.category !== categoryFilter) {
          return false;
        }
        if (accountFilter !== 'all') {
          if (accountFilter.startsWith('card:')) {
            if (tx.cardId !== accountFilter.slice(5)) return false;
          } else if (
            tx.accountId !== accountFilter &&
            tx.targetAccountId !== accountFilter
          ) {
            return false;
          }
        }
        if (query.trim()) {
          const acc = state.accounts.find((a) => a.id === tx.accountId);
          const card = tx.cardId
            ? state.cards.find((c) => c.id === tx.cardId)
            : undefined;
          const extra = `${acc?.institution ?? ''} ${acc?.name ?? ''} ${card?.issuer ?? ''} ${card?.name ?? ''}`;
          if (!matchesTransactionSearch(tx, query, extra)) return false;
        }
        return true;
      }),
    [
      sorted,
      state.accounts,
      state.cards,
      selectedMonth,
      allMonths,
      query,
      filterMode,
      categoryFilter,
      accountFilter,
    ]
  );

  const visible = useMemo(
    () => pageSlice(filtered, visibleCount),
    [filtered, visibleCount]
  );

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amountCents;
      if (tx.type === 'expense') expense += tx.amountCents;
    }
    return { income, expense, net: income - expense };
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
    (categoryFilter !== 'all' ? 1 : 0) + (accountFilter !== 'all' ? 1 : 0);
  const hasAnyFilter =
    query.trim() !== '' ||
    filterMode !== 'all' ||
    secondaryFilterCount > 0 ||
    allMonths;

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
    setQuery('');
    setFilterMode('all');
    setAccountFilter('all');
    setAllMonths(false);
    onCategoryFilterChange('all');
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
      `lumen-transacoes-${allMonths ? 'completo' : selectedMonth}.csv`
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

  const todayISO = getTodayISO();

  /** Menu "⋯" da linha: editar, alternar situação e excluir. */
  const renderRowMenu = (tx: Transaction, openUp: boolean) => {
    const open = openMenuId === tx.id;
    const itemClass =
      'flex w-full min-h-[44px] items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-surface-muted-hover hover:bg-surface-subtle-hover';
    return (
      <div className="relative shrink-0 self-center">
        <button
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
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-ink-muted hover:text-ink-hover hover:bg-surface-muted-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
        >
          <MoreVertical className="h-5 w-5" aria-hidden="true" />
        </button>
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
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  onDeleteTransaction(tx.id);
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
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      {/* Toolbar + resumo compacto */}
      <div className="lumen-card rounded-panel bg-card shadow-card p-3.5 sm:p-card-md flex flex-col gap-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative w-full lg:max-w-sm">
            <Search
              className="h-4 w-4 text-ink-faint absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, categoria ou valor..."
              aria-label="Buscar transação"
              className="w-full min-h-[48px] rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-sm text-ink placeholder:text-ink-placeholder focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-3 sm:flex sm:items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-full border border-accent-border-softer bg-accent-tint hover:bg-accent-tint-strong px-3 sm:px-3.5 py-2 text-xs font-semibold text-ink-strong transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              <FileUp className="h-3.5 w-3.5 text-accent-text-strong" aria-hidden="true" />
              <span>Importar extrato</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-full border border-border hover:bg-surface-subtle-hover disabled:opacity-40 px-3 sm:px-3.5 py-2 text-xs font-semibold text-ink-strong transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              <Download className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
            <button
              type="button"
              onClick={onAddTransaction}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-full bg-accent hover:bg-accent-hover px-3 sm:px-3.5 py-2 text-xs font-bold text-on-accent transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova transação</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full py-0.5"
            role="group"
            aria-label="Filtrar por tipo"
          >
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={filterMode === tab.id}
                onClick={() => setFilterMode(tab.id)}
                className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
                  filterMode === tab.id
                    ? 'bg-primary text-on-solid shadow-xs'
                    : 'bg-surface-muted text-ink-muted hover:text-ink-hover hover:bg-surface-strong-hover'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-expanded={moreFiltersOpen}
            aria-controls="transactions-more-filters"
            aria-label={
              secondaryFilterCount > 0
                ? `Mais filtros, ${secondaryFilterCount} ativo${secondaryFilterCount > 1 ? 's' : ''}`
                : 'Mais filtros'
            }
            onClick={() => setMoreFiltersOpen((v) => !v)}
            className={`relative ml-auto inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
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
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-full bg-surface-muted p-1"
            role="group"
            aria-label="Período das transações"
          >
            <button
              type="button"
              aria-pressed={!allMonths}
              onClick={() => setAllMonths(false)}
              className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
                !allMonths
                  ? 'bg-card text-ink shadow-xs ring-1 ring-inset ring-ink-faint'
                  : 'text-ink-muted hover:text-ink-hover'
              }`}
            >
              Este mês
            </button>
            <button
              type="button"
              aria-pressed={allMonths}
              onClick={() => setAllMonths(true)}
              className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
                allMonths
                  ? 'bg-card text-ink shadow-xs ring-1 ring-inset ring-ink-faint'
                  : 'text-ink-muted hover:text-ink-hover'
              }`}
            >
              Todos
            </button>
          </div>

          {categoryFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onCategoryFilterChange('all')}
              aria-label={`Remover filtro de categoria ${categoryFilter}`}
              className="inline-flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-accent-border-softer bg-accent-tint px-3 py-1.5 text-xs font-semibold text-accent-text-deep transition-colors hover:bg-accent-tint-strong cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              <span className="min-w-0 break-words text-left">{categoryFilter}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
          {accountFilterLabel && (
            <button
              type="button"
              onClick={() => setAccountFilter('all')}
              aria-label={`Remover filtro de conta ${accountFilterLabel}`}
              className="inline-flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-accent-border-softer bg-accent-tint px-3 py-1.5 text-xs font-semibold text-accent-text-deep transition-colors hover:bg-accent-tint-strong cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              <span className="min-w-0 break-words text-left">{accountFilterLabel}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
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
              className="w-full sm:w-auto min-h-[40px] rounded-control border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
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
              className="w-full sm:w-auto min-h-[40px] rounded-control border border-border bg-card px-3 py-1.5 text-xs font-medium text-ink-strong focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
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

            {hasAnyFilter && (
              <button
                type="button"
                onClick={clearFilters}
                className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1 rounded-control px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink-hover hover:bg-card-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring sm:ml-auto"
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
      </div>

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
            <p className="text-sm font-semibold text-ink-strong">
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
              <button
                type="button"
                onClick={onAddTransaction}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent hover:bg-accent-hover px-4 py-2.5 text-xs font-bold text-on-accent transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova transação</span>
              </button>
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border hover:bg-surface-subtle-hover px-4 py-2.5 text-xs font-semibold text-ink-secondary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Limpar filtros</span>
                </button>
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
                        // Toque na linha abre a edição; botões internos
                        // (chip, menu) cuidam das próprias ações.
                        if ((e.target as HTMLElement).closest('button')) return;
                        onEditTransaction(tx);
                      }}
                      className="group relative px-4 sm:px-5 py-3 transition-colors hover:bg-surface-subtle/80 cursor-pointer"
                    >
                      <div className="flex items-start gap-3">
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
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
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
            <button
              type="button"
              onClick={() =>
                setVisibleCount((count) => count + TRANSACTIONS_PAGE_SIZE)
              }
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-border px-5 py-2.5 text-sm font-semibold text-ink-strong transition-colors hover:bg-surface-subtle-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              Carregar mais
            </button>
            <p className="mt-2 text-xs text-ink-muted" aria-live="polite">
              Mostrando{' '}
              <span className="font-numbers">{visible.length}</span> de{' '}
              <span className="font-numbers">{filtered.length}</span>{' '}
              transações
            </p>
          </div>
        )}
      </div>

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
