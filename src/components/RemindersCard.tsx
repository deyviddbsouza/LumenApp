import React from 'react';
import { Bell, ChevronRight, Clock, CreditCard, Gauge, Repeat, Target, TrendingDown } from 'lucide-react';
import type { Reminder } from '../utils/reminders';
import { Button } from './ui/Button';
import { formatBRL, formatDateBR } from '../utils/formatters';

interface RemindersCardProps {
  reminders: Reminder[];
  privacyHidden: boolean;
  onAction: (reminder: Reminder) => void;
  /** Atalho direto do aviso de fatura para pagar aquele cartão. */
  onPayCardInvoice?: (cardId: string) => void;
  className?: string;
}

const KIND_ICON = {
  'card-due': CreditCard,
  'overdue-pending': Clock,
  'budget-limit': Gauge,
  'goal-overdue': Target,
  'subscription-renewal': Repeat,
  'negative-projected-balance': TrendingDown,
  'card-limit': Gauge,
} as const;

/** Central de avisos da tela principal; some quando não há avisos. */
export const RemindersCard: React.FC<RemindersCardProps> = ({
  reminders,
  privacyHidden,
  onAction,
  onPayCardInvoice,
  className,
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
    if (r.kind === 'goal-overdue') {
      return `Meta em atraso · ${r.goalTitle}`;
    }
    if (r.kind === 'subscription-renewal') {
      if (r.count === 1) {
        return (r.daysUntilDue ?? 0) === 0
          ? `Assinatura renova hoje · ${r.singleTitle}`
          : `Assinatura renova em ${r.daysUntilDue} dia(s) · ${r.singleTitle}`;
      }
      return `${r.count} assinaturas renovam em até 3 dias`;
    }
    if (r.kind === 'negative-projected-balance') {
      return 'Saldo projetado negativo';
    }
    if (r.kind === 'card-limit') {
      return (r.percent ?? 0) >= 100
        ? `Limite do cartão estourado · ${r.cardLabel}`
        : `Cartão perto do limite · ${r.cardLabel}`;
    }
    return (r.percent ?? 0) >= 100
      ? `Orçamento estourado · ${r.category}`
      : `Orçamento no limite · ${r.category}`;
  };

  const detail = (r: Reminder): React.ReactNode => {
    if (r.kind === 'card-due') {
      return (
        <>
          <span className="font-numbers font-semibold text-expense-text">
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
          <span className="font-numbers font-semibold text-expense-text">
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
    if (r.kind === 'subscription-renewal') {
      return (
        <>
          <span className="font-numbers font-semibold text-expense-text">
            {money(r.amountCents)}
          </span>
          {r.dueDate && (
            <>
              {' '}· próxima cobrança{' '}
              <span className="font-numbers">{formatDateBR(r.dueDate)}</span>
            </>
          )}
          {r.count !== undefined && r.count > 1 && r.subscriptionNames && (
            <> · {r.subscriptionNames.join(', ')}</>
          )}
        </>
      );
    }
    if (r.kind === 'negative-projected-balance') {
      return (
        <>
          pode chegar a{' '}
          <span className="font-numbers font-semibold text-expense-text">
            {money(r.amountCents)}
          </span>
          {r.projectedDate && (
            <>
              {' '}em{' '}
              <span className="font-numbers">
                {formatDateBR(r.projectedDate)}
              </span>
            </>
          )}{' '}
          com pendências e faturas previstas
        </>
      );
    }
    if (r.kind === 'card-limit') {
      return (
        <>
          <span className="font-numbers font-semibold text-ink">
            {money(r.amountCents)}
          </span>{' '}
          comprometidos de{' '}
          <span className="font-numbers">{money(r.limitCents ?? 0)}</span> (
          <span className="font-numbers font-semibold">{r.percent}%</span> do
          limite)
        </>
      );
    }
    if (r.kind === 'goal-overdue') {
      return (
        <>
          faltam{' '}
          <span className="font-numbers font-semibold text-expense-text">
            {money(r.amountCents)}
          </span>
          {r.targetDate && (
            <>
              {' '}· alvo era{' '}
              <span className="font-numbers">{formatDateBR(r.targetDate)}</span>
              {r.daysOverdue ? ` (${r.daysOverdue}d atrás)` : ''}
            </>
          )}
        </>
      );
    }
    return (
      <>
        <span className="font-numbers font-semibold text-ink">
          {money(r.amountCents)}
        </span>{' '}
        de <span className="font-numbers">{money(r.limitCents ?? 0)}</span> (
        <span className="font-numbers font-semibold">{r.percent}%</span> do
        planejado)
      </>
    );
  };

  return (
    <section aria-label="Avisos" className={className}>
      <div className="flex items-center gap-2 px-1 mb-2.5">
        <h2 className="text-[15px] font-bold text-ink-secondary">Avisos</h2>
        <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-accent px-1.5 py-0.5 font-numbers text-xs font-bold text-on-accent">
          {reminders.length}
        </span>
      </div>
      <div className="lumen-card rounded-panel bg-card p-3 sm:p-4 shadow-card">
        <div className="divide-y divide-border-subtle">
          {reminders.map((reminder) => {
            const Icon = KIND_ICON[reminder.kind];
            const danger = reminder.severity === 'danger';
            return (
              <div
                key={reminder.id}
                className="flex items-start gap-2 rounded-card px-2 py-3 hover:bg-surface-subtle-hover transition-colors"
              >
              <button
                type="button"
                onClick={() => onAction(reminder)}
                className="lumen-press flex-1 min-w-0 flex items-start gap-3 text-left cursor-pointer"
              >
                <span
                  className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                    danger
                      ? 'bg-danger-tint text-danger-text-bright'
                      : 'bg-accent-tint text-accent-text-strong'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-ink break-words">
                    {title(reminder)}
                  </span>
                  <span className="block text-xs text-ink-muted break-words">
                    {detail(reminder)}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 text-accent-text shrink-0"
                  aria-hidden="true"
                />
              </button>
              {reminder.kind === 'card-due' &&
                reminder.cardId &&
                onPayCardInvoice && (
                  <Button
                    type="button"
                    variant="dark"
                    onClick={() => onPayCardInvoice(reminder.cardId!)}
                    aria-label={`Pagar fatura · ${reminder.cardLabel}`}
                    className="shrink-0 self-center"
                  >
                    Pagar fatura
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        <p className="flex items-center gap-1.5 px-2 pt-2.5 text-xs text-ink-muted">
          <Bell className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
          Liga e desliga cada aviso em Mais → Lembretes.
        </p>
      </div>
    </section>
  );
};
