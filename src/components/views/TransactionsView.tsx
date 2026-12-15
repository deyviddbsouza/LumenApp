import React, { useEffect, useMemo, useState } from 'react';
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
import { StatementImportModal } from '../StatementImportModal';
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
import { categoryIcon } from '../categoryIcons';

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

  // Paginação volta ao início quando o recorte muda.
  useEffect(() => {
    setVisibleCount(TRANSACTIONS_PAGE_SIZE);
    setOpenMenuId(null);
  }, [query, filterMode, categoryFilter, accountFilter, allMonths, selectedMonth]);

  // Menu "⋯" fecha com Escape (clique fora fecha pelo backdrop).
  useEffect(() => {
    if (!openMenuId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openMenuId]);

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
      'flex w-full min-h-[44px] items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-[#F1F5F9] hover:bg-[#F8FAFC]';
    return (
      <div className="relative shrink-0 self-center">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Mais ações para ${tx.title}`}
          onClick={() => setOpenMenuId(open ? null : tx.id)}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
        >
          <MoreVertical className="h-5 w-5" aria-hidden="true" />
        </button>
        {open && (
          <>
            <button
              type="button"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setOpenMenuId(null)}
              className="fixed inset-0 z-10 cursor-default"
            />
            <div
              role="menu"
              aria-label={`Ações para ${tx.title}`}
              className={`absolute right-0 z-20 w-56 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white py-1.5 shadow-xl shadow-slate-900/10 ${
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
                className={`${itemClass} text-[#1E293B]`}
              >
                <Pencil className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                Editar
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenuId(null);
                  onTogglePaid(tx.id);
                }}
                className={`${itemClass} text-[#1E293B]`}
              >
                {tx.status === 'paid' ? (
                  <Clock className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                ) : (
                  <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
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
                className={`${itemClass} text-rose-700 hover:bg-rose-50 focus-visible:bg-rose-50`}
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
      <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-3.5 sm:p-5 flex flex-col gap-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative w-full lg:max-w-sm">
            <Search
              className="h-4 w-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por nome, categoria ou valor..."
              aria-label="Buscar transação"
              className="w-full min-h-[48px] rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] pl-10 pr-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-amber-700 focus:ring-2 focus:ring-amber-700/30"
            />
          </div>

          <div className="grid grid-cols-1 min-[420px]:grid-cols-3 sm:flex sm:items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#1E293B] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
            >
              <FileUp className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>Importar extrato</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-full border border-[#E2E8F0] hover:bg-[#F8FAFC] disabled:opacity-40 px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#1E293B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
            >
              <Download className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
            <button
              type="button"
              onClick={onAddTransaction}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3 sm:px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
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
                className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 ${
                  filterMode === tab.id
                    ? 'bg-[#0F172A] text-white shadow-xs'
                    : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]'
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
            className={`relative ml-auto inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 ${
              secondaryFilterCount > 0
                ? 'border-amber-300 bg-amber-50 text-[#92400E]'
                : 'border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Mais filtros</span>
            {secondaryFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 font-numbers text-xs font-bold text-slate-950">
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
            className="inline-flex rounded-full bg-[#F1F5F9] p-1"
            role="group"
            aria-label="Período das transações"
          >
            <button
              type="button"
              aria-pressed={!allMonths}
              onClick={() => setAllMonths(false)}
              className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 ${
                !allMonths
                  ? 'bg-white text-[#0F172A] shadow-xs ring-1 ring-inset ring-[#64748B]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Este mês
            </button>
            <button
              type="button"
              aria-pressed={allMonths}
              onClick={() => setAllMonths(true)}
              className={`min-h-[36px] rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 ${
                allMonths
                  ? 'bg-white text-[#0F172A] shadow-xs ring-1 ring-inset ring-[#64748B]'
                  : 'text-[#475569] hover:text-[#0F172A]'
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
              className="inline-flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-[#92400E] transition-colors hover:bg-amber-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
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
              className="inline-flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-[#92400E] transition-colors hover:bg-amber-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
            >
              <span className="min-w-0 break-words text-left">{accountFilterLabel}</span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>

        {moreFiltersOpen && (
          <div
            id="transactions-more-filters"
            className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 rounded-2xl bg-[#F8FAFC] border border-[#F1F5F9] p-2.5"
          >
            <select
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value)}
              aria-label="Filtrar por categoria"
              className="w-full sm:w-auto min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] focus:outline-none focus:border-amber-700 focus:ring-2 focus:ring-amber-700/30"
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
              className="w-full sm:w-auto min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#1E293B] focus:outline-none focus:border-amber-700 focus:ring-2 focus:ring-amber-700/30"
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
                className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#475569] hover:text-[#0F172A] hover:bg-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 sm:ml-auto"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Limpar filtros</span>
              </button>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2.5 border-t border-[#F1F5F9] pt-3.5">
          <div className="min-w-0">
            <dt className="text-xs text-[#475569]">Receitas</dt>
            <dd className="mt-0.5 font-numbers text-sm sm:text-base font-bold text-emerald-700 whitespace-nowrap">
              {mask(formatBRL(totals.income, true))}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-[#475569]">Despesas</dt>
            <dd className="mt-0.5 font-numbers text-sm sm:text-base font-bold text-rose-700 whitespace-nowrap">
              {mask(formatBRL(-totals.expense))}
            </dd>
          </div>
          <div className="min-w-0 col-span-2 sm:col-span-1 flex items-baseline justify-between gap-3 sm:block sm:text-right">
            <dt className="text-xs text-[#475569]">
              Saldo{' '}
              <span className="font-numbers">({filtered.length} {filtered.length === 1 ? 'item' : 'itens'})</span>
            </dt>
            <dd
              className={`mt-0.5 font-numbers text-sm sm:text-base font-bold whitespace-nowrap ${
                totals.net > 0
                  ? 'text-emerald-700'
                  : totals.net < 0
                    ? 'text-rose-700'
                    : 'text-[#0F172A]'
              }`}
            >
              {mask(formatBRL(totals.net, true))}
            </dd>
          </div>
        </dl>
      </div>

      {/* Lista agrupada por dia */}
      <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 overflow-hidden">
        {filtered.length > 0 && (
          <p className="border-b border-[#F1F5F9] px-4 sm:px-5 py-2.5 text-xs text-[#475569]">
            <span className="font-numbers font-semibold text-[#1E293B]">
              {filtered.length}
            </span>{' '}
            {filtered.length === 1 ? 'transação' : 'transações'}
            {hasAnyFilter ? ' neste recorte' : ''}
            {visible.length < filtered.length && (
              <>
                {' '}
                · mostrando{' '}
                <span className="font-numbers font-semibold text-[#1E293B]">
                  {visible.length}
                </span>
              </>
            )}
          </p>
        )}
        {filtered.length === 0 ? (
          <div className="py-12 sm:py-14 px-6 text-center">
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhuma transação encontrada.
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Registre uma receita, despesa, compra no cartão ou transferência.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onAddTransaction}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nova transação</span>
              </button>
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] hover:bg-[#F8FAFC] px-4 py-2.5 text-xs font-semibold text-[#334155] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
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
              className={groupIndex > 0 ? 'border-t border-[#F1F5F9]' : undefined}
            >
              <div className="flex items-baseline justify-between gap-3 px-4 sm:px-5 pt-4 pb-1.5">
                <h2 className="text-[13px] sm:text-sm font-bold text-[#334155]">
                  {group.label}
                </h2>
                <span
                  className={`font-numbers text-xs sm:text-[13px] font-semibold whitespace-nowrap ${
                    group.totalCents > 0
                      ? 'text-emerald-700'
                      : group.totalCents < 0
                        ? 'text-rose-700'
                        : 'text-[#64748B]'
                  }`}
                >
                  {mask(formatBRL(group.totalCents, true))}
                </span>
              </div>

              <ul className="divide-y divide-[#F8FAFC] pb-2">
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
                      className="group relative px-4 sm:px-5 py-3 transition-colors hover:bg-[#F8FAFC]/80 cursor-pointer"
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-100"
                          aria-hidden="true"
                        >
                          <CategoryIcon className="h-5 w-5" />
                        </span>

                        <div className="min-w-0 flex-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            aria-label={`Editar ${tx.title}`}
                            className="block max-w-full break-words text-left text-sm font-semibold text-[#0F172A] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 rounded"
                          >
                            {tx.title}
                            {tx.installmentTotal && (
                              <span className="ml-1.5 font-numbers text-xs font-normal text-[#475569]">
                                · {tx.installmentCurrent ?? 1}/{tx.installmentTotal}
                              </span>
                            )}
                          </button>
                          <p className="mt-0.5 break-words text-xs text-[#475569]">
                            {tx.category} · {originLabel(tx)}
                          </p>
                          {dueBadge && (
                            <span
                              className={`mt-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${
                                dueBadge.kind === 'overdue'
                                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                                  : 'border-amber-300 bg-amber-50 text-[#92400E]'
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
                                ? 'text-emerald-700'
                                : tx.type === 'transfer'
                                  ? 'text-[#B45309]'
                                  : 'text-rose-700'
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
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 ${
                              tx.status === 'paid'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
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
          <div className="border-t border-[#F1F5F9] px-4 sm:px-5 py-4 text-center">
            <button
              type="button"
              onClick={() =>
                setVisibleCount((count) => count + TRANSACTIONS_PAGE_SIZE)
              }
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#E2E8F0] px-5 py-2.5 text-sm font-semibold text-[#1E293B] transition-colors hover:bg-[#F8FAFC] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700"
            >
              Carregar mais
            </button>
            <p className="mt-2 text-xs text-[#475569]" aria-live="polite">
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
          <StatementImportModal
            accounts={state.accounts}
            cards={state.cards}
            customCategories={state.categories}
            existingTransactions={state.transactions}
            onClose={() => setImportOpen(false)}
            onImport={onImportTransactions}
            onAdjustAccountBalance={onAdjustAccountBalance}
          />
        </ErrorBoundary>
      )}
    </div>
  );
};
