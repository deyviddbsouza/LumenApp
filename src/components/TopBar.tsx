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
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

  return (
    <header className="sticky top-0 z-30 min-h-14 sm:min-h-16 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 sm:pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:pb-3 border-b border-border bg-surface/95 backdrop-blur-md px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-haspopup="dialog"
          aria-label="Abrir menu de navegação"
          className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center -ml-1.5 rounded-chip text-ink hover:bg-surface-muted-hover cursor-pointer shrink-0"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <h1 className="font-display text-sm min-[400px]:text-base sm:text-lg font-bold text-ink whitespace-nowrap">
          {SECTION_TITLES[activeSection]}
        </h1>

        {showMonthNav && (
          <div className="hidden sm:inline-flex items-center gap-1 ml-1 md:ml-3 rounded-chip border border-border bg-card px-1.5 py-1 shadow-2xs shrink-0">
            <button
              type="button"
              onClick={() => onShiftMonth(-1)}
              aria-label="Mês anterior"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-chip text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="px-2 text-xs font-semibold text-ink whitespace-nowrap min-w-[112px] text-center">
              {formatMonthLabel(selectedMonth)}
            </span>
            <button
              type="button"
              onClick={() => onShiftMonth(1)}
              aria-label="Próximo mês"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-chip text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover cursor-pointer"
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
          className="inline-flex items-center justify-center gap-1.5 rounded-chip border border-border bg-card hover:bg-surface-subtle-hover min-h-[44px] min-w-[44px] sm:min-w-0 px-2.5 py-2 text-xs font-medium text-ink transition-colors cursor-pointer"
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
          title={user.name}
          aria-label={`Meu perfil, ${user.name}`}
          className="hidden sm:inline-flex items-center gap-2 rounded-chip border border-border bg-card hover:bg-surface-subtle-hover pl-1.5 pr-2.5 md:pr-3 py-1.5 text-xs font-medium text-ink transition-colors cursor-pointer"
        >
          <span
            className="h-7 w-7 rounded-full flex items-center justify-center text-on-solid text-xs font-bold shrink-0"
            style={{ backgroundColor: user.avatarColor || '#0F172A' }}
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
          className="inline-flex items-center gap-1.5 rounded-chip bg-accent hover:bg-accent-hover min-h-[44px] px-2.5 sm:px-4 py-2 text-xs font-bold text-on-accent transition-colors whitespace-nowrap shrink-0 shadow-xs cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sm:hidden">Lançar</span>
          <span className="hidden sm:inline">Novo lançamento</span>
        </button>
      </div>
    </header>
  );
};
