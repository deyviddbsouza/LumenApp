import { Button, IconButton } from './ui/Button';
import React from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Plus } from 'lucide-react';
import type { SectionId } from '../types/lumen';
import type { AuthUser } from '../data/apiClient';
import { formatMonthLabel } from '../utils/formatters';
import { SECTION_LABELS } from '../utils/sectionLabels';
import { PWAInstallButton } from './PWAInstallButton';
import { ChristmasLights } from './ChristmasDecor';
import { NewYearSparkles } from './NewYearDecor';

interface TopBarProps {
  user: AuthUser;
  activeSection: SectionId;
  selectedMonth: string;
  privacyHidden: boolean;
  onTogglePrivacy: () => void;
  onShiftMonth: (delta: number) => void;
  onOpenNewTransaction: () => void;
  onOpenProfile: () => void;
}

// Título da tela = mesmo nome da navegação (fonte única em
// utils/sectionLabels.ts), no desktop e no celular.
const SECTION_TITLES: Record<SectionId, string> = SECTION_LABELS;

export const TopBar: React.FC<TopBarProps> = ({
  user,
  activeSection,
  selectedMonth,
  privacyHidden,
  onTogglePrivacy,
  onShiftMonth,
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
      {/* Franja de luzinhas de Natal pendurada na borda de baixo
          da TopBar (só 1–26/dez): decorativa, sem toque, abaixo
          de qualquer modal. Fora da época, null. */}
      <ChristmasLights className="absolute inset-x-0 -bottom-5 h-6" />
      {/* Franja de brilhos de Ano Novo no mesmo lugar (só
          27/dez–2/jan): decorativa, sem toque. Fora da época, null. */}
      <NewYearSparkles className="absolute inset-x-0 -bottom-5 h-6" />
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <h1 className="font-display text-sm min-[400px]:text-base sm:text-lg font-bold text-ink whitespace-nowrap">
          {SECTION_TITLES[activeSection]}
        </h1>

        {showMonthNav && (
          <div className="hidden sm:inline-flex items-center gap-1 ml-1 md:ml-3 rounded-chip border border-border bg-card px-1.5 py-1 shadow-2xs shrink-0">
            <IconButton shape="rounded"
              type="button"
              onClick={() => onShiftMonth(-1)}
              aria-label="Mês anterior"
              className="text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </IconButton>
            <span className="px-2 text-xs font-semibold text-ink whitespace-nowrap min-w-[112px] text-center">
              {formatMonthLabel(selectedMonth)}
            </span>
            <IconButton shape="rounded"
              type="button"
              onClick={() => onShiftMonth(1)}
              aria-label="Próximo mês"
              className="text-ink-muted hover:text-ink-hover hover:bg-surface-subtle-hover"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <PWAInstallButton variant="topbar" />

        <IconButton shape="rounded"
          type="button"
          onClick={onTogglePrivacy}
          title={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
          aria-label={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
          className="gap-1.5 border border-border bg-card hover:bg-surface-subtle-hover sm:min-w-0 px-2.5 py-2 text-xs font-medium text-ink"
        >
          {privacyHidden ? (
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden md:inline">
            {privacyHidden ? 'Valores ocultos' : 'Privacidade'}
          </span>
        </IconButton>

        <button
          type="button"
          onClick={onOpenProfile}
          title={user.name}
          aria-label={`${SECTION_LABELS.profile}, ${user.name}`}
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

        {/* Abaixo do desktop quem lança é o + central da barra
            inferior (leque), então o botão sai da TopBar. No desktop
            não há barra inferior nem leque, e Contas/Planejamento/
            Perfil não têm outro caminho de lançar — fica só no lg+. */}
        <Button
          type="button"
          onClick={onOpenNewTransaction}
          className="max-lg:hidden px-4 shrink-0 shadow-xs"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Novo lançamento</span>
        </Button>
      </div>
    </header>
  );
};
