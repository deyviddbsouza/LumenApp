import React, { useMemo, useState } from 'react';
import { Check, Download, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { LumenState } from '../../data/lumenRepository';
import type { Transaction, TransactionType } from '../../types/lumen';
import { formatBRL, formatFullDateBR, formatMonthLabel } from '../../utils/formatters';

interface TransactionsViewProps {
  state: LumenState;
  selectedMonth: string;
  onAddTransaction: () => void;
  onEditTransaction: (tx: Transaction) => void;
  onTogglePaid: (id: string) => void;
  onDeleteTransaction: (id: string) => void;
}

type FilterMode = 'all' | TransactionType | 'pending';

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  state,
  selectedMonth,
  onAddTransaction,
  onEditTransaction,
  onTogglePaid,
  onDeleteTransaction,
}) => {
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [allMonths, setAllMonths] = useState<boolean>(false);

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
        if (accountFilter !== 'all') {
          if (accountFilter.startsWith('card:')) {
            if (tx.cardId !== accountFilter.slice(5)) return false;
          } else if (tx.accountId !== accountFilter && tx.targetAccountId !== accountFilter) {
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
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar transação..."
              aria-label="Buscar transação"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40"
            />
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            role="group"
            aria-label="Filtrar por tipo"
          >
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'income', label: 'Receitas' },
                { id: 'expense', label: 'Despesas' },
                { id: 'transfer', label: 'Transf.' },
                { id: 'pending', label: 'Pendentes' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterMode === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            aria-label="Filtrar por conta ou cartão"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none"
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
            className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              allMonths
                ? 'border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400'
                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {allMonths ? 'Exibindo todos os meses' : formatMonthLabel(selectedMonth)}
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-40 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={onAddTransaction}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova transação</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] px-5 py-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Receitas no filtro
          </span>
          <span className="font-mono tabular-nums text-sm font-semibold text-emerald-600 dark:text-emerald-400">
            {formatBRL(totals.income, true)}
          </span>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] px-5 py-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Despesas no filtro
          </span>
          <span className="font-mono tabular-nums text-sm font-semibold text-rose-600 dark:text-rose-400">
            {formatBRL(-totals.expense)}
          </span>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] px-5 py-3.5 flex items-center justify-between">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Balanço ({filtered.length} itens)
          </span>
          <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
            {formatBRL(totals.net, true)}
          </span>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma transação encontrada.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Registre uma receita, despesa, compra no cartão ou transferência.
            </p>
            <button
              type="button"
              onClick={onAddTransaction}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova transação</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4">Categoria</th>
                  <th className="py-3 px-4">Conta / Cartão</th>
                  <th className="py-3 px-4">Situação</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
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
                      className="h-11 hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatFullDateBR(tx.date)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 max-w-[260px] truncate">
                        {tx.title}
                        {tx.installmentTotal && (
                          <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400">
                            · {tx.installmentCurrent ?? 1}/{tx.installmentTotal}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {tx.category}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {tx.type === 'transfer'
                          ? `${acc?.institution ?? 'Origem'} → ${targetAcc?.institution ?? 'Destino'}`
                          : card
                          ? `${card.issuer} ${card.name}`
                          : acc?.institution ?? 'Conta'}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <span
                          className={
                            tx.status === 'paid'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {tx.status === 'paid'
                            ? tx.cardId
                              ? 'Fatura paga'
                              : 'Efetivado'
                            : tx.cardId
                            ? 'Na fatura'
                            : 'Pendente'}
                        </span>
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                          tx.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : tx.type === 'transfer'
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatBRL(
                          tx.type === 'income' ? tx.amountCents : -tx.amountCents,
                          true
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
                                ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
                                : 'text-slate-400 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            title="Editar transação"
                            aria-label="Editar transação"
                            className="p-1.5 rounded-md text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTransaction(tx.id)}
                            title="Excluir transação"
                            aria-label="Excluir transação"
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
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
        )}
      </div>
    </div>
  );
};
