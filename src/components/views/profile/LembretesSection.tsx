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
    <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
      <div>
        <h3 className="text-[15px] font-bold text-[#334155]">Lembretes</h3>
        <p className="text-xs text-[#475569] mt-0.5">
          Avisos que aparecem na tela principal. A escolha fica salva neste
          aparelho, para a sua conta.
        </p>
      </div>
      <div className="divide-y divide-[#F1F5F9]">
        {REMINDER_TOGGLES.map((item) => {
          const enabled = reminderPrefs[item.kind];
          return (
            <div key={item.kind} className="flex items-center gap-3 py-3">
              <span className="h-10 w-10 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                <Bell className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-[#0F172A]">
                  {item.label}
                </span>
                <span className="block text-xs text-[#64748B]">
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
                className="min-h-[40px] inline-flex items-center cursor-pointer shrink-0"
              >
                <span
                  aria-hidden="true"
                  className={`relative h-7 w-12 rounded-full transition-colors ${
                    enabled ? 'bg-amber-600' : 'bg-[#E2E8F0]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-all ${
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
