import React, { useEffect } from 'react';
import {
  ChevronRight,
  CreditCard,
  LayoutDashboard,
  ListOrdered,
  Home,
  LogOut,
  MoreHorizontal,
  Plus,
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
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen, onCloseMobile]);

  const initials = user.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-white text-slate-950 border-r border-slate-200 px-4 py-5">
      <div>
        {/* Brand Zone */}
        <div className="flex items-center justify-between px-2 pb-5">
          <div className="flex items-center gap-2.5">
            <svg
              viewBox="0 0 28 28"
              className="h-7 w-7 shrink-0 text-amber-500"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="14"
                cy="14"
                r="10"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray="47 16"
                transform="rotate(-25 14 14)"
              />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
            <div>
              <span className="font-display text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap block leading-none">
                Lumen
              </span>
              <span className="text-xs uppercase tracking-wider whitespace-nowrap text-slate-600">
                Finanças pessoais
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar menu"
            className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 cursor-pointer"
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
              ? 'bg-slate-100 border-slate-300 shadow-sm'
              : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="h-9 w-9 rounded-full flex items-center justify-center text-white text-xs font-display font-bold shrink-0 ring-2 ring-amber-400/40"
              style={{ backgroundColor: user.avatarColor || '#0F172A' }}
            >
              {initials || 'U'}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-950 break-words">
                {user.name}
              </p>
              <p className="text-xs text-slate-600 [overflow-wrap:anywhere]">{user.email}</p>
            </div>
          </div>
          <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" aria-hidden="true" />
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
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all cursor-pointer ${
                  isActive
                    ? 'bg-slate-950 text-white font-semibold shadow-sm'
                    : 'text-slate-600 font-medium hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-amber-400' : 'text-slate-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="break-words">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Workspace Utilities */}
      <div className="pt-4 border-t border-slate-200 space-y-1">
        <PWAInstallButton variant="sidebar" />

        <button
          type="button"
          onClick={onClearAllData}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-rose-700 transition-colors cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Limpar meus dados</span>
        </button>

        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-950 transition-colors cursor-pointer"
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
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Menu de navegação">
          <div
            className="fixed inset-0 bg-[#020617]/65 backdrop-blur-xs"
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

export const MobileBottomNav: React.FC<{
  activeSection: SectionId;
  onSelectSection: (section: SectionId) => void;
  onNewTransaction: () => void;
}> = ({ activeSection, onSelectSection, onNewTransaction }) => {
  const tabs: Array<{
    id: SectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Principal', icon: Home },
    { id: 'transactions', label: 'Transações', icon: ListOrdered },
  ];
  const rightTabs: typeof tabs = [
    { id: 'budgets', label: 'Planejamento', icon: Target },
    { id: 'profile', label: 'Mais', icon: MoreHorizontal },
  ];

  const renderTab = (tab: (typeof tabs)[number]) => {
    const Icon = tab.icon;
    const isActive =
      activeSection === tab.id ||
      (tab.id === 'profile' && activeSection === 'accounts');
    return (
      <button
        key={tab.id}
        type="button"
        aria-current={isActive ? 'page' : undefined}
        onClick={() => onSelectSection(tab.id)}
        className={`min-h-[52px] min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-2xl px-0 py-1 text-xs transition-colors cursor-pointer ${
          isActive
            ? 'text-[#B45309] font-bold bg-amber-50'
            : 'text-[#475569] font-medium hover:text-[#B45309]'
        }`}
      >
        <Icon
          className={`h-5 w-5 shrink-0 ${
            isActive ? 'text-[#B45309]' : 'text-[#64748B]'
          }`}
          aria-hidden="true"
        />
        <span className="whitespace-nowrap tracking-tight">{tab.label}</span>
      </button>
    );
  };

  return (
    <nav
      aria-label="Navegação inferior"
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E2E8F0] bg-white/95 backdrop-blur-md px-1 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.375rem)]"
    >
      {/* Colunas proporcionais ao comprimento do rótulo: "Planejamento"
          inteiro (sem truncar) mesmo em 320px, mantendo o piso de 12px. */}
      <div className="grid grid-cols-[1.02fr_1.18fr_0.92fr_1.38fr_0.72fr] items-end">
        {tabs.map(renderTab)}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onNewTransaction}
            aria-label="Novo lançamento"
            className="-mt-7 h-14 w-14 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-lg shadow-amber-500/30 flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
          >
            <Plus className="h-7 w-7" aria-hidden="true" />
          </button>
        </div>
        {rightTabs.map(renderTab)}
      </div>
    </nav>
  );
};
