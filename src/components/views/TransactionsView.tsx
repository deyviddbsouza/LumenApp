import React, { useMemo, useState } from 'react';
import { Check, Download, FileUp, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { LumenState } from '../../data/lumenRepository';
import type { Transaction, TransactionType } from '../../types/lumen';
import { StatementImportModal } from '../StatementImportModal';
import {
  ALL_CATEGORIES,
  formatBRL,
  formatFullDateBR,
  formatMonthLabel,
} from '../../utils/formatters';

interface TransactionsViewProps {
  state: LumenState;
  selectedMonth: string;
  categoryFilter: string;
  privacyHidden: boolean;
  onCategoryFilterChange: (cat: string) => void;
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onTogglePaid: (id: string) => void;
  onDeleteTransaction: (id: string) => void;
  onImportTransactions: (
    inputs: Array<Omit<Transaction, 'id'>>
  ) => Promise<number>;
}

type FilterMode = 'all' | TransactionType | 'pending';

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  state,
  selectedMonth,
  categoryFilter,
  privacyHidden,
  onCategoryFilterChange,
  onAddTransaction,
  onEditTransaction,
  onTogglePaid,
  onDeleteTransaction,
  onImportTransactions,
}) => {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [allMonths, setAllMonths] = useState<boolean>(false);
  const [importOpen, setImportOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...state.transactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .filter((tx) => {
        if (!allMonths && !tx.date.startsWith(selectedMonth)) return false;
        if (filterMode === 'pending' && tx.status === 'paid') return false;
        if (
          filterMode !== 'all' &&
          filterMode !== 'pending' &&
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
        if (q) {
          const acc = state.accounts.find((a) => a.id === tx.accountId);
          const card = tx.cardId
            ? state.cards.find((c) => c.id === tx.cardId)
            : undefined;
          const haystack = `${tx.title} ${tx.category} ${acc?.institution ?? ''} ${card?.name ?? ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
  }, [
    state.transactions,
    state.accounts,
    state.cards,
    selectedMonth,
    allMonths,
    query,
    filterMode,
    categoryFilter,
    accountFilter,
  ]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.type === 'income') income += tx.amountCents;
      if (tx.type === 'expense') expense += tx.amountCents;
    }
    return { income, expense, net: income - expense };
  }, [filtered]);

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);

  const handleExportCsv = () => {
    const header = 'Data,Descrição,Categoria,Tipo,Situação,Valor (BRL)\n';
    const rows = filtered
      .map((tx) => {
        const val = (
          (tx.type === 'expense' ? -tx.amountCents : tx.amountCents) / 100
        ).toFixed(2);
        return `"${tx.date}","${tx.title.replace(/"/g, '""')}","${tx.category}","${tx.type}","${tx.status}","${val}"`;
      })
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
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

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      {/* Toolbar */}
      <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-3.5 sm:p-4 shadow-2xs flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
            <div className="relative w-full sm:max-w-xs">
              <Search
                className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar transação..."
                aria-label="Buscar transação"
                className="w-full min-h-[48px] rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] pl-10 pr-4 py-3 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
              />
            </div>

            <div className="overflow-x-auto no-scrollbar max-w-full">
              <div
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]"
                role="group"
                aria-label="Filtrar por tipo"
              >
                {(
                  [
                    { id: 'all', label: 'Todas' },
                    { id: 'income', label: 'Receitas' },
                    { id: 'expense', label: 'Despesas' },
                    { id: 'transfer', label: 'Transferências' },
                    { id: 'pending', label: 'Pendentes' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filterMode === tab.id
                        ? 'bg-[#0F172A] text-white shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#1E293B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              <span>Importar extrato</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filtered.length === 0}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] disabled:opacity-40 px-3 sm:px-3.5 py-2 text-xs font-semibold text-[#1E293B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <Download className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
              <span>Exportar CSV</span>
            </button>
            <button
              type="button"
              onClick={onAddTransaction}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3 sm:px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova transação</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 pt-0.5">
          <select
            value={categoryFilter}
            onChange={(e) => onCategoryFilterChange(e.target.value)}
            aria-label="Filtrar por categoria"
            className="w-full sm:w-auto min-h-[38px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#1E293B] focus:outline-none"
          >
            <option value="all">Todas as categorias</option>
            {ALL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            aria-label="Filtrar por conta ou cartão"
            className="w-full sm:w-auto min-h-[38px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-xs font-medium text-[#1E293B] focus:outline-none"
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

          <button
            type="button"
            onClick={() => setAllMonths((v) => !v)}
            className={`w-full sm:w-auto min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              allMonths
                ? 'border-[#0F172A] bg-[#0F172A]/10 text-[#0F172A]'
                : 'border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
            }`}
          >
            {allMonths ? 'Exibindo todos os meses' : formatMonthLabel(selectedMonth)}
          </button>

          {categoryFilter !== 'all' && (
            <button
              type="button"
              onClick={() => onCategoryFilterChange('all')}
              className="w-full sm:w-auto min-h-[38px] inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F172A] text-white px-2.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              <span>Categoria: {categoryFilter}</span>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="lumen-stagger grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
        <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 px-4 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between shadow-2xs">
          <span className="text-xs text-[#475569]">Receitas no filtro</span>
          <span className="font-numbers text-sm font-bold text-emerald-700">
            {mask(formatBRL(totals.income, true))}
          </span>
        </div>
        <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 px-4 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between shadow-2xs">
          <span className="text-xs text-[#475569]">Despesas no filtro</span>
          <span className="font-numbers text-sm font-bold text-rose-700">
            {mask(formatBRL(-totals.expense))}
          </span>
        </div>
        <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 px-4 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between shadow-2xs">
          <span className="text-xs text-[#475569]">
            Balanço ({filtered.length} itens)
          </span>
          <span className="font-numbers text-sm font-bold text-[#0F172A]">
            {mask(formatBRL(totals.net, true))}
          </span>
        </div>
      </div>

      {/* Ledger: Card View on Mobile (< md), Adaptive Table on Tablet & Desktop (>= md) */}
      <div className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 overflow-hidden shadow-2xs">
        {filtered.length === 0 ? (
          <div className="py-12 sm:py-14 px-6 text-center">
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhuma transação encontrada.
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Registre uma receita, despesa, compra no cartão ou transferência.
            </p>
            <button
              type="button"
              onClick={onAddTransaction}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova transação</span>
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Card List (< 768px) */}
            <div className="md:hidden divide-y divide-[#F1F5F9]">
              {filtered.map((tx) => {
                const acc = state.accounts.find((a) => a.id === tx.accountId);
                const targetAcc = tx.targetAccountId
                  ? state.accounts.find((a) => a.id === tx.targetAccountId)
                  : undefined;
                const card = tx.cardId
                  ? state.cards.find((c) => c.id === tx.cardId)
                  : undefined;

                const originLabel =
                  tx.type === 'transfer'
                    ? `${acc?.institution ?? 'Origem'} → ${targetAcc?.institution ?? 'Destino'}`
                    : card
                    ? `${card.issuer} ${card.name}`
                    : acc?.institution ?? 'Conta';

                return (
                  <div key={tx.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#0F172A] truncate">
                          {tx.title}
                          {tx.installmentTotal && (
                            <span className="ml-1.5 text-xs font-normal text-[#475569]">
                              · {tx.installmentCurrent ?? 1}/{tx.installmentTotal}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-xs text-[#475569] truncate">
                          {formatFullDateBR(tx.date)} · {tx.category} · {originLabel}
                        </p>
                      </div>

                      <span
                        className={`font-numbers text-sm font-bold whitespace-nowrap shrink-0 ${
                          tx.type === 'income'
                            ? 'text-emerald-700'
                            : tx.type === 'transfer'
                            ? 'text-[#D97706]'
                            : 'text-rose-700'
                        }`}
                      >
                        {mask(
                          formatBRL(
                            tx.type === 'income' ? tx.amountCents : -tx.amountCents,
                            true
                          )
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onTogglePaid(tx.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                          tx.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                        }`}
                      >
                        {tx.status === 'paid'
                          ? tx.cardId
                            ? 'Fatura paga'
                            : 'Efetivado'
                          : tx.cardId
                          ? 'Na fatura'
                          : 'Pendente'}
                      </button>

                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onTogglePaid(tx.id)}
                          aria-label={`Alternar situação de ${tx.title}`}
                          className={`p-2 rounded-md transition-colors cursor-pointer ${
                            tx.status === 'paid'
                              ? 'text-emerald-700 hover:bg-emerald-50'
                              : 'text-[#64748B] hover:text-emerald-700 hover:bg-[#F1F5F9]'
                          }`}
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTransaction(tx)}
                          aria-label={`Editar ${tx.title}`}
                          className="p-2 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          aria-label={`Excluir ${tx.title}`}
                          className="p-2 rounded-md text-[#64748B] hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tablet & Desktop Table (>= 768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-4">Data</th>
                    <th className="py-3 px-4">Descrição</th>
                    <th className="hidden lg:table-cell py-3 px-4">Categoria</th>
                    <th className="py-3 px-4">Conta / Cartão</th>
                    <th className="py-3 px-4">Situação</th>
                    <th className="py-3 px-4 text-right">Valor</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-sm">
                  {filtered.map((tx) => {
                    const acc = state.accounts.find((a) => a.id === tx.accountId);
                    const targetAcc = tx.targetAccountId
                      ? state.accounts.find((a) => a.id === tx.targetAccountId)
                      : undefined;
                    const card = tx.cardId
                      ? state.cards.find((c) => c.id === tx.cardId)
                      : undefined;

                    return (
                      <tr
                        key={tx.id}
                        className="h-12 hover:bg-[#F8FAFC] transition-colors"
                      >
                        <td className="py-2.5 px-4 font-numbers text-xs text-[#475569] whitespace-nowrap">
                          {formatFullDateBR(tx.date)}
                        </td>
                        <td className="py-2.5 px-4 max-w-[240px]">
                          <p className="font-semibold text-[#0F172A] truncate">
                            {tx.title}
                            {tx.installmentTotal && (
                              <span className="ml-2 text-xs font-normal text-[#475569]">
                                · {tx.installmentCurrent ?? 1}/{tx.installmentTotal}
                              </span>
                            )}
                          </p>
                          <p className="lg:hidden text-[11px] text-[#475569] truncate">
                            {tx.category}
                          </p>
                        </td>
                        <td className="hidden lg:table-cell py-2.5 px-4 text-xs text-[#475569] whitespace-nowrap">
                          {tx.category}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-[#475569] whitespace-nowrap">
                          {tx.type === 'transfer'
                            ? `${acc?.institution ?? 'Origem'} → ${targetAcc?.institution ?? 'Destino'}`
                            : card
                            ? `${card.issuer} ${card.name}`
                            : acc?.institution ?? 'Conta'}
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onTogglePaid(tx.id)}
                            title="Clique para alternar situação"
                            className={`px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors ${
                              tx.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                            }`}
                          >
                            {tx.status === 'paid'
                              ? tx.cardId
                                ? 'Fatura paga'
                                : 'Efetivado'
                              : tx.cardId
                              ? 'Na fatura'
                              : 'Pendente'}
                          </button>
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-numbers font-semibold whitespace-nowrap ${
                            tx.type === 'income'
                              ? 'text-emerald-700'
                              : tx.type === 'transfer'
                              ? 'text-[#D97706]'
                              : 'text-rose-700'
                          }`}
                        >
                          {mask(
                            formatBRL(
                              tx.type === 'income' ? tx.amountCents : -tx.amountCents,
                              true
                            )
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onTogglePaid(tx.id)}
                              title={
                                tx.status === 'paid'
                                  ? 'Marcar como pendente'
                                  : 'Marcar como efetivado'
                              }
                              aria-label="Alternar situação"
                              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                                tx.status === 'paid'
                                  ? 'text-emerald-700 hover:bg-emerald-50'
                                  : 'text-[#64748B] hover:text-emerald-700 hover:bg-[#F1F5F9]'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditTransaction(tx)}
                              title="Editar transação"
                              aria-label="Editar transação"
                              className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTransaction(tx.id)}
                              title="Excluir transação"
                              aria-label="Excluir transação"
                              className="p-1.5 rounded-md text-[#64748B] hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {importOpen && (
        <StatementImportModal
          accounts={state.accounts}
          cards={state.cards}
          existingTransactions={state.transactions}
          onClose={() => setImportOpen(false)}
          onImport={onImportTransactions}
        />
      )}
    </div>
  );
};