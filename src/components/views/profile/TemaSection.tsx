import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemePreference } from '../../../utils/theme';
import type { ProfileViewProps } from './profileTypes';

const THEME_OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}> = [
  {
    value: 'light',
    label: 'Claro',
    subtitle: 'A identidade atual do Lumen',
    icon: <Sun className="h-5 w-5" aria-hidden="true" />,
  },
  {
    value: 'dark',
    label: 'Escuro',
    subtitle: 'Mais confortável à noite',
    icon: <Moon className="h-5 w-5" aria-hidden="true" />,
  },
  {
    value: 'system',
    label: 'Sistema',
    subtitle: 'Segue o tema do aparelho',
    icon: <Monitor className="h-5 w-5" aria-hidden="true" />,
  },
];

interface TemaSectionProps {
  themePreference: ThemePreference;
  onThemePreferenceChange: ProfileViewProps['onThemePreferenceChange'];
}

export const TemaSection: React.FC<TemaSectionProps> = ({
  themePreference,
  onThemePreferenceChange,
}) => {
  return (
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div>
        <h3 className="text-[15px] font-bold text-[#334155]">Tema</h3>
        <p className="text-xs text-[#475569] mt-0.5">
          O claro é o padrão do Lumen. A escolha fica salva neste aparelho,
          para a sua conta.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-label="Tema do aplicativo"
        className="grid grid-cols-3 gap-2"
      >
        {THEME_OPTIONS.map((option) => {
          const selected = themePreference === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onThemePreferenceChange(option.value)}
              className={`min-h-[76px] min-w-0 rounded-2xl border px-2.5 sm:px-3 py-3 text-left cursor-pointer transition-colors ${
                selected
                  ? 'border-amber-700 bg-amber-50'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9]'
              }`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  selected
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-amber-50 text-amber-600'
                }`}
              >
                {option.icon}
              </span>
              <span className="mt-2 block text-sm font-semibold text-[#0F172A]">
                {option.label}
              </span>
              <span className="block text-xs text-[#64748B] break-words">
                {option.subtitle}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
