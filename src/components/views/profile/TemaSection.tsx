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
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
      <div>
        <h3 className="text-[15px] font-bold text-ink-secondary">Tema</h3>
        <p className="text-xs text-ink-muted mt-0.5">
          O claro é o padrão do Lumen. A escolha fica salva na sua conta e
          vale em todos os aparelhos.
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
              className={`min-h-[76px] min-w-0 rounded-card border px-2.5 sm:px-3 py-3 text-left cursor-pointer transition-colors ${
                selected
                  ? 'border-accent-border bg-accent-tint'
                  : 'border-border bg-surface-subtle hover:bg-surface-muted-hover'
              }`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  selected
                    ? 'bg-accent text-on-accent'
                    : 'bg-accent-tint text-accent-text-strong'
                }`}
              >
                {option.icon}
              </span>
              <span className="mt-2 block text-sm font-semibold text-ink">
                {option.label}
              </span>
              <span className="block text-xs text-ink-faint break-words">
                {option.subtitle}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
