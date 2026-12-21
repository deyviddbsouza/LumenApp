// Toolbar de Transações: busca, ações, abas de tipo, período, chips de
// filtro, "Mais filtros" e resumo de totais. Extraída de
// TransactionsView sem mudança visual/comportamento; o estado dos
// filtros continua na view.
import React from 'react';
import {
  ChevronDown,
  Check,
  Download,
  FileUp,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button, Chip } from '../../ui/Button';
import type { LumenState } from '../../../data/lumenRepository';
import { formatBRL, parseBRLInputToCents } from '../../../utils/formatters';
import { allCategoryNames } from '../../../utils/categories';
import type {
  TransactionFilterMode,
  TransactionListFilters,
  TransactionPeriod,
  TransactionSort,
} from '../../../utils/transactionsList';

const FILTER_TABS: Array<{ id: TransactionFilterMode; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'income', label: 'Receitas' },
  { id: 'expense', label: 'Despesas' },
  { id: 'card', label: 'Cartão' },
  { id: 'transfer', label: 'Transferências' },
  { id: 'pending', label: 'Pendentes' },
];

export interface TransactionsToolbarProps {
  state: LumenState;
  query: string;
  onQueryChange: (value: string) => void;
  filterMode: TransactionFilterMode;
  onFilterModeChange: (value: TransactionFilterMode) => void;
  filters: TransactionListFilters;
  setFilters: React.Dispatch<React.SetStateAction<TransactionListFilters>>;
  onPeriodChange: (value: TransactionPeriod) => void;
  categoryFilter: string;
  onCategoryFilterChange: (cat: string) => void;
  accountFilter: string;
  onAccountFilterChange: (value: string) => void;
  accountFilterLabel: string | null;
  secondaryFilterCount: number;
  hasAnyFilter: boolean;
  moreFiltersOpen: boolean;
  setMoreFiltersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  minAmountInput: string;
  setMinAmountInput: (value: string) => void;
  maxAmountInput: string;
  setMaxAmountInput: (value: string) => void;
  clearFilters: () => void;
  filteredCount: number;
  totals: { income: number; expense: number; transfer: number; net: number };
  mask: (formatted: string) => string;
  selecting: boolean;
  showBulkSelect: boolean;
  onToggleSelecting: () => void;
  onOpenImport: () => void;
  onExportCsv: () => void;
  onExportPdf: () => void;
  onAddTransaction: () => void;
}

export const TransactionsToolbar: React.FC<TransactionsToolbarProps> = ({
  state,
  query,
  onQueryChange: setQuery,
  filterMode,
  onFilterModeChange: setFilterMode,
  filters,
  setFilters,
  onPeriodChange: setPeriod,
  categoryFilter,
  onCategoryFilterChange,
  accountFilter,
  onAccountFilterChange: setAccountFilter,
  accountFilterLabel,
  secondaryFilterCount,
  hasAnyFilter,
  moreFiltersOpen,
  setMoreFiltersOpen,
  minAmountInput,
  setMinAmountInput,
  maxAmountInput,
  setMaxAmountInput,
  clearFilters,
  filteredCount,
  totals,
  mask,
  selecting,
  showBulkSelect,
  onToggleSelecting,
  onOpenImport,
  onExportCsv: handleExportCsv,
  onExportPdf: handleExportPdf,
  onAddTransaction,
}) => {
  return (
    <>
      {/* Toolbar + resumo compacto */}
      <div className="lumen-card rounded-panel bg-card shadow-card p-3.5 sm:p-card-md flex flex-col gap-3">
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

          {/* Celular: secundárias em grade 2×2 e Nova transação em
              destaque na largura cheia — antes eram 5 botões empilhados
              ocupando meia tela. Do sm pra cima, linha como sempre. */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2 shrink-0">
            <Button variant="tint"
              type="button"
              onClick={onOpenImport}
              className="text-ink-strong shrink-0 whitespace-normal text-center leading-tight"
            >
              <FileUp className="h-3.5 w-3.5 shrink-0 text-accent-text-strong" aria-hidden="true" />
              <span className="break-words">Importar extrato</span>
            </Button>
            <Button variant="secondary"
              type="button"
              onClick={handleExportCsv}
              disabled={filteredCount === 0}
              className="sm:px-3.5 text-ink-strong shrink-0 whitespace-normal text-center leading-tight"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden="true" />
              <span className="break-words">Exportar CSV</span>
            </Button>
            <Button variant="secondary"
              type="button"
              onClick={handleExportPdf}
              disabled={filteredCount === 0}
              className={`sm:px-3.5 text-ink-strong shrink-0 whitespace-normal text-center leading-tight ${showBulkSelect ? '' : 'col-span-2 sm:col-span-1'}`}
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden="true" />
              <span className="break-words">Exportar PDF</span>
            </Button>
            {showBulkSelect && (
              <Button variant="secondary"
                type="button"
                aria-pressed={selecting}
                onClick={onToggleSelecting}
                className="sm:px-3.5 text-ink-strong shrink-0 whitespace-normal text-center leading-tight"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-ink" aria-hidden="true" />
                <span className="break-words">{selecting ? 'Cancelar seleção' : 'Selecionar'}</span>
              </Button>
            )}
            <Button
              type="button"
              onClick={onAddTransaction}
              className="col-span-2 sm:col-span-1 sm:px-3.5 shrink-0 whitespace-normal text-center leading-tight"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words">Nova transação</span>
            </Button>
          </div>
        </div>

        {/* Chips quebram em linhas em vez de rolar cortando o próximo
            ("Cartã…" sem indicação de rolagem). */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            className="contents"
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
            className="grid w-full grid-cols-4 rounded-panel bg-surface-muted p-1 sm:inline-flex sm:w-auto sm:rounded-full"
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
                className="px-1.5 text-center leading-tight whitespace-normal sm:px-3.5 sm:whitespace-nowrap"
              >
                <span className="break-words">{label}</span>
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

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 border-t border-border-subtle pt-3">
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
              <span className="font-numbers">({filteredCount} {filteredCount === 1 ? 'item' : 'itens'})</span>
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
    </>
  );
};
