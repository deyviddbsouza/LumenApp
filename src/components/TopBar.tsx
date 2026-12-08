import React from 'react';
import { ChevronLeft, ChevronRight, Menu, Plus } from 'lucide-react';
import type { SectionId } from '../types/lumen';
import { formatMonthLabel } from '../utils/formatters';

interface TopBarProps {
  activeSection: SectionId;
  selectedMonth: string;
  onShiftMonth: (delta: number) => void;
  onOpenMobileMenu: () => void;
  onOpenNewTransaction: () => void;
}

const SECTION_TITLES: Record<SectionId, string> = {
  overview: 'Dashboard',
  transactions: 'Transações',
  accounts: 'Contas e Cartões',
  budgets: 'Planejamento',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  selectedMonth,
  onShiftMonth,
  onOpenMobileMenu,
  onOpenNewTransaction,
}) => {
  const showMonthNav =
    activeSection === 'overview' ||
    activeSection === 'transactions' ||
    activeSection === 'budgets';

  return (
    <header className="sticky top-0 z-30 h-16 border-b border-slate-200 dark:border-slate-800/90 bg-[#F4F6FA]/90 dark:bg-[#07090E]/90 backdrop-blur-md px-4 sm:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Abrir menu de navegação"
          className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <h1 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
          {SECTION_TITLES[activeSection]}
        </h1>

        {showMonthNav && (
          <div className="hidden sm:inline-flex items-center gap-1 ml-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] px-1.5 py-1">
            <button
              type="button"
              onClick={() => onShiftMonth(-1)}
              aria-label="Mês anterior"
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="px-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap min-w-[116px] text-center">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => onShiftMonth(1)}
              aria-label="Próximo mês"
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onOpenNewTransaction}
          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Novo lançamento</span>
        </button>
      </div>
    </header>
  );
};
