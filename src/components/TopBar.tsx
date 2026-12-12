import React from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Menu, Plus } from 'lucide-react';
import type { SectionId } from '../types/lumen';
import type { AuthUser } from '../data/apiClient';
import { formatMonthLabel } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  user: AuthUser;
  activeSection: SectionId;
  selectedMonth: string;
  privacyHidden: boolean;
  onTogglePrivacy: () => void;
  onShiftMonth: (delta: number) => void;
  onOpenMobileMenu: () => void;
  onOpenNewTransaction: () => void;
  onOpenProfile: () => void;
}

const SECTION_TITLES: Record<SectionId, string> = {
  overview: 'Dashboard',
  transactions: 'Transações',
  accounts: 'Contas e Cartões',
  budgets: 'Planejamento',
  profile: 'Meu Perfil',
};

export const TopBar: React.FC<TopBarProps> = ({
  user,
  activeSection,
  selectedMonth,
  privacyHidden,
  onTogglePrivacy,
  onShiftMonth,
  onOpenMobileMenu,
  onOpenNewTransaction,
  onOpenProfile,
}) => {
  const showMonthNav =
    activeSection === 'overview' ||
    activeSection === 'transactions' ||
    activeSection === 'budgets';

  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <header className="sticky top-0 z-30 h-14 sm:h-16 border-b border-[#E6DDD3] bg-[#F7F3EE]/95 backdrop-blur-md px-3.5 sm:px-6 lg:px-8 flex items-center justify-between gap-2.5 sm:gap-4">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Abrir menu de navegação"
          className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center -ml-1.5 rounded-lg text-[#5C2E14] hover:bg-[#EBE2D8] cursor-pointer shrink-0"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <h1 className="font-display text-base sm:text-lg font-bold text-[#2B170C] truncate">
          {SECTION_TITLES[activeSection]}
        </h1>

        {showMonthNav && (
          <div className="hidden sm:inline-flex items-center gap-1 ml-1 md:ml-3 rounded-lg border border-[#E2D6C8] bg-white px-1.5 py-1 shadow-2xs shrink-0">
            <button
              type="button"
              onClick={() => onShiftMonth(-1)}
              aria-label="Mês anterior"
              className="p-1.5 rounded text-[#7A5E4B] hover:text-[#3E1E0C] hover:bg-[#F5EFE8] cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="px-2 text-xs font-semibold text-[#3E1E0C] whitespace-nowrap min-w-[112px] text-center">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => onShiftMonth(1)}
              aria-label="Próximo mês"
              className="p-1.5 rounded text-[#7A5E4B] hover:text-[#3E1E0C] hover:bg-[#F5EFE8] cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <PWAInstallButton variant="topbar" />

        <button
          type="button"
          onClick={onTogglePrivacy}
          title={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
          aria-label={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2D6C8] bg-white hover:bg-[#F5EFE8] min-h-[38px] min-w-[38px] sm:min-w-0 px-2.5 py-2 text-xs font-medium text-[#5C2E14] transition-colors cursor-pointer"
        >
          {privacyHidden ? (
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden md:inline">
            {privacyHidden ? 'Valores ocultos' : 'Privacidade'}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenProfile}
          className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-[#E2D6C8] bg-white hover:bg-[#F5EFE8] pl-1.5 pr-2.5 md:pr-3 py-1.5 text-xs font-medium text-[#3E1E0C] transition-colors cursor-pointer"
        >
          <span
            className="h-6 w-6 rounded-full flex items-center justify-center text-white text-[10px] font-bold shrink-0"
            style={{ backgroundColor: user.avatarColor || '#5C2E14' }}
          >
            {initials || 'U'}
          </span>
          <span className="max-w-[84px] md:max-w-[110px] truncate">
            {user.name.split(' ')[0]}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenNewTransaction}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#5C2E14] hover:bg-[#46220D] min-h-[38px] px-3 sm:px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sm:hidden">Lançar</span>
          <span className="hidden sm:inline">Novo lançamento</span>
        </button>
      </div>
    </header>
  );
};
