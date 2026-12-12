import React from 'react';
import {
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Target,
  Trash2,
  UserCircle,
  X,
} from 'lucide-react';
import type { SectionId } from '../types/lumen';
import type { AuthUser } from '../data/apiClient';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  user: AuthUser;
  activeSection: SectionId;
  onSelectSection: (section: SectionId) => void;
  onLogout: () => void;
  onClearAllData: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transações', icon: ListOrdered },
  { id: 'accounts', label: 'Contas e Cartões', icon: CreditCard },
  { id: 'budgets', label: 'Planejamento', icon: Target },
  { id: 'profile', label: 'Meu Perfil', icon: UserCircle },
];

export const Sidebar: React.FC<SidebarProps> = ({
  user,
  activeSection,
  onSelectSection,
  onLogout,
  onClearAllData,
  mobileOpen,
  onCloseMobile,
}) => {
  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#3E1E0C] text-[#FBF7F2] border-r border-[#572D15] px-4 py-5 shadow-lg">
      <div>
        {/* Brand Zone */}
        <div className="flex items-center justify-between px-2 pb-5">
          <div className="flex items-center gap-2.5">
            <svg
              viewBox="0 0 28 28"
              className="h-7 w-7 shrink-0 text-[#F2C88A]"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="14"
                cy="14"
                r="11"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeDasharray="44 12"
              />
              <circle cx="14" cy="14" r="5" fill="currentColor" fillOpacity="0.9" />
            </svg>
            <div>
              <span className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap block leading-none">
                Lumen
              </span>
              <span className="text-[10px] uppercase tracking-widest text-[#E9C9A1]/75">
                Private Finance
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar menu"
            className="lg:hidden p-1.5 rounded-lg text-[#E9C9A1] hover:text-white hover:bg-[#522912] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Interactive User Profile Card -> Goes to Profile Section */}
        <button
          type="button"
          onClick={() => {
            onSelectSection('profile');
            onCloseMobile();
          }}
          className={`w-full mb-5 p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 text-left cursor-pointer ${
            activeSection === 'profile'
              ? 'bg-[#6A3617] border-[#F2C88A]/50 shadow-sm'
              : 'bg-[#522912] border-[#6B381B] hover:bg-[#5E3016]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="h-9 w-9 rounded-full flex items-center justify-center text-white text-xs font-display font-bold shrink-0 ring-2 ring-[#F2C88A]/40"
              style={{ backgroundColor: user.avatarColor || '#5C2E14' }}
            >
              {initials || 'U'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {user.name}
              </p>
              <p className="text-[11px] text-[#E9C9A1]/80 truncate">{user.email}</p>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-[#F2C88A] shrink-0" aria-hidden="true" />
        </button>

        {/* Navigation Links */}
        <nav className="space-y-1.5" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#3E1E0C] font-semibold shadow-sm'
                    : 'text-[#F2E6DA]/85 font-medium hover:bg-[#522912] hover:text-white'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#5C2E14]' : 'text-[#E9C9A1]'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Workspace Utilities */}
      <div className="pt-4 border-t border-[#5A3018] space-y-1">
        <PWAInstallButton variant="sidebar" />

        <button
          type="button"
          onClick={onClearAllData}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-[#E9C9A1]/80 hover:bg-[#522912] hover:text-rose-200 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Limpar meus dados</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-[#F2E6DA]/90 hover:bg-[#522912] hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Sair da conta</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1F0E05]/65 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[82vw] h-full">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
};

const MOBILE_TAB_LABELS: Record<SectionId, string> = {
  overview: 'Início',
  transactions: 'Extrato',
  accounts: 'Contas',
  budgets: 'Metas',
  profile: 'Perfil',
};

export const MobileBottomNav: React.FC<{
  activeSection: SectionId;
  onSelectSection: (section: SectionId) => void;
}> = ({ activeSection, onSelectSection }) => {
  return (
    <nav
      aria-label="Navegação inferior"
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E6DDD3] bg-[#FAF7F3]/95 backdrop-blur-md px-1 pt-1 pb-[calc(env(safe-area-inset-bottom)+0.25rem)]"
    >
      <div className="grid grid-cols-5 gap-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] transition-colors cursor-pointer ${
                isActive
                  ? 'text-[#5C2E14] font-bold bg-[#5C2E14]/10'
                  : 'text-[#7A5E4B] font-medium hover:text-[#3E1E0C]'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? 'text-[#5C2E14]' : 'text-[#8C6D56]'
                }`}
                aria-hidden="true"
              />
              <span className="truncate max-w-full">
                {MOBILE_TAB_LABELS[item.id]}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
