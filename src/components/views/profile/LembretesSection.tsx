import React from 'react';
import {
  Bell,
} from 'lucide-react';
import type { ReminderKind } from '../../../utils/reminders';
import type { ReminderPrefs } from '../../../utils/reminders';
import type { ProfileViewProps } from './profileTypes';
import type { ProfileForm } from './useProfileForm';

const REMINDER_TOGGLES: Array<{
  kind: ReminderKind;
  label: string;
  subtitle: string;
}> = [
  {
    kind: 'card-due',
    label: 'Fatura vencendo',
    subtitle: 'Aviso 3 dias antes, no dia e se vencer',
  },
  {
    kind: 'overdue-pending',
    label: 'Pendente vencido',
    subtitle: 'Lançamento pendente que passou da data',
  },
  {
    kind: 'budget-limit',
    label: 'Orçamento no limite',
    subtitle: 'Ao atingir 80% e 100% do planejado',
  },
  {
    kind: 'goal-overdue',
    label: 'Meta em atraso',
    subtitle: 'Meta que passou da data-alvo sem atingir o valor',
  },
  {
    kind: 'subscription-renewal',
    label: 'Assinatura a renovar',
    subtitle: 'Cobrança nos próximos 3 dias, agrupada num aviso só',
  },
  {
    kind: 'negative-projected-balance',
    label: 'Saldo projetado negativo',
    subtitle: 'Pendências e faturas podem deixar o saldo negativo em 30 dias',
  },
  {
    kind: 'card-limit',
    label: 'Cartão perto do limite',
    subtitle: 'Comprometido a partir de 80% do limite do cartão',
  },
];

interface LembretesSectionProps {
  form: ProfileForm;
  reminderPrefs: ReminderPrefs;
  onReminderPrefsChange: ProfileViewProps['onReminderPrefsChange'];
}

export const LembretesSection: React.FC<LembretesSectionProps> = ({ form, reminderPrefs, onReminderPrefsChange }) => {
  const {
  } = form;
  return (
    <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
      <div>
        <h3 className="text-[15px] font-bold text-ink-secondary">Lembretes</h3>
        <p className="text-xs text-ink-muted mt-0.5">
          Avisos que aparecem na tela principal. A escolha fica salva na
          sua conta e vale em todos os aparelhos.
        </p>
      </div>
      <div className="divide-y divide-border-subtle">
        {REMINDER_TOGGLES.map((item) => {
          const enabled = reminderPrefs[item.kind];
          return (
            <div key={item.kind} className="flex items-center gap-3 py-3">
              <span className="h-10 w-10 shrink-0 rounded-full bg-accent-tint text-accent-text-strong flex items-center justify-center">
                <Bell className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">
                  {item.label}
                </span>
                <span className="block text-xs text-ink-faint">
                  {item.subtitle}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={`${item.label}: ${enabled ? 'ligado' : 'desligado'}`}
                onClick={() =>
                  onReminderPrefsChange({
                    ...reminderPrefs,
                    [item.kind]: !enabled,
                  })
                }
                className="min-h-[44px] inline-flex items-center cursor-pointer shrink-0"
              >
                <span
                  aria-hidden="true"
                  className={`relative h-7 w-12 rounded-full transition-colors ${
                    enabled ? 'bg-accent-deep' : 'bg-surface-strong'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-6 w-6 rounded-full bg-card shadow-sm transition-all ${
                      enabled ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
