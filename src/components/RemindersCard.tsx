import React from 'react';
import { Bell, ChevronRight, Clock, CreditCard, Gauge } from 'lucide-react';
import type { Reminder } from '../utils/reminders';
import { formatBRL, formatDateBR } from '../utils/formatters';

interface RemindersCardProps {
  reminders: Reminder[];
  privacyHidden: boolean;
  onAction: (reminder: Reminder) => void;
}

const KIND_ICON = {
  'card-due': CreditCard,
  'overdue-pending': Clock,
  'budget-limit': Gauge,
} as const;

/** Central de avisos da tela principal; some quando não há avisos. */
export const RemindersCard: React.FC<RemindersCardProps> = ({
  reminders,
  privacyHidden,
  onAction,
}) => {
  if (reminders.length === 0) return null;

  const money = (cents: number) =>
    privacyHidden ? 'R$ ••••••' : formatBRL(cents);

  const title = (r: Reminder): string => {
    if (r.kind === 'card-due') {
      if ((r.daysUntilDue ?? 0) < 0) return `Fatura vencida · ${r.cardLabel}`;
      if (r.daysUntilDue === 0) return `Fatura vence hoje · ${r.cardLabel}`;
      if (r.daysUntilDue === 1) return `Fatura vence amanhã · ${r.cardLabel}`;
      return `Fatura vence em ${r.daysUntilDue} dias · ${r.cardLabel}`;
    }
    if (r.kind === 'overdue-pending') {
      return r.count === 1
        ? `Lançamento vencido · ${r.singleTitle}`
        : `${r.count} lançamentos vencidos`;
    }
    return (r.percent ?? 0) >= 100
      ? `Orçamento estourado · ${r.category}`
      : `Orçamento no limite · ${r.category}`;
  };

  const detail = (r: Reminder): React.ReactNode => {
    if (r.kind === 'card-due') {
      return (
        <>
          <span className="font-numbers font-semibold text-rose-700">
            {money(r.amountCents)}
          </span>
          {r.dueDate && (
            <>
              {' '}
              · vencimento{' '}
              <span className="font-numbers">{formatDateBR(r.dueDate)}</span>
            </>
          )}
        </>
      );
    }
    if (r.kind === 'overdue-pending') {
      return (
        <>
          <span className="font-numbers font-semibold text-rose-700">
            {money(r.amountCents)}
          </span>{' '}
          pendente
          {r.oldestDate && (
            <>
              {' '}
              · desde{' '}
              <span className="font-numbers">{formatDateBR(r.oldestDate)}</span>
            </>
          )}
        </>
      );
    }
    return (
      <>
        <span className="font-numbers font-semibold text-[#0F172A]">
          {money(r.amountCents)}
        </span>{' '}
        de <span className="font-numbers">{money(r.limitCents ?? 0)}</span> (
        <span className="font-numbers font-semibold">{r.percent}%</span> do
        planejado)
      </>
    );
  };

  return (
    <section aria-label="Avisos">
      <div className="flex items-center gap-2 px-1 mb-2.5">
        <h2 className="text-[15px] font-bold text-[#334155]">Avisos</h2>
        <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-amber-400 px-1.5 py-0.5 font-numbers text-[11px] font-bold text-slate-950">
          {reminders.length}
        </span>
      </div>
      <div className="lumen-card rounded-3xl bg-white p-3 sm:p-4 shadow-sm shadow-slate-900/5">
        <div className="divide-y divide-[#F1F5F9]">
          {reminders.map((reminder) => {
            const Icon = KIND_ICON[reminder.kind];
            const danger = reminder.severity === 'danger';
            return (
              <button
                key={reminder.id}
                type="button"
                onClick={() => onAction(reminder)}
                className="lumen-press w-full flex items-center gap-3 rounded-2xl px-2 py-3 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer"
              >
                <span
                  className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                    danger
                      ? 'bg-rose-50 text-rose-600'
                      : 'bg-amber-50 text-amber-600'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-[#0F172A] truncate">
                    {title(reminder)}
                  </span>
                  <span className="block text-xs text-[#475569] truncate">
                    {detail(reminder)}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 text-[#B45309] shrink-0"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
        <p className="flex items-center gap-1.5 px-2 pt-2.5 text-[11px] text-[#475569]">
          <Bell className="h-3.5 w-3.5 text-[#B45309]" aria-hidden="true" />
          Liga e desliga cada aviso em Mais → Lembretes.
        </p>
      </div>
    </section>
  );
};
