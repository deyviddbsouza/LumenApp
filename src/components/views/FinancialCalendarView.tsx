import React, { useMemo, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { LumenState } from '../../data/lumenRepository';
import {
  formatBRL,
  formatFullDateBR,
  formatMonthLabel,
  getTodayISO,
} from '../../utils/formatters';
import {
  buildFinancialCalendar,
  type CalendarDay,
  type CalendarItem,
} from '../../utils/financialCalendar';

interface FinancialCalendarViewProps {
  state: LumenState;
  selectedMonth: string;
  privacyHidden: boolean;
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

const MARKER_CLASS: Record<CalendarItem['kind'], string> = {
  'pending-income': 'bg-income',
  'pending-expense': 'bg-expense',
  'pending-transfer': 'bg-ink-faint',
  'card-invoice': 'bg-accent',
  subscription: 'bg-ink-secondary',
};

const LEGEND: Array<{ kind: CalendarItem['kind']; label: string }> = [
  { kind: 'pending-expense', label: 'A pagar' },
  { kind: 'pending-income', label: 'A receber' },
  { kind: 'card-invoice', label: 'Fatura' },
  { kind: 'subscription', label: 'Assinatura' },
  { kind: 'pending-transfer', label: 'Transferência' },
];

export const FinancialCalendarView: React.FC<FinancialCalendarViewProps> = ({
  state,
  selectedMonth,
  privacyHidden,
}) => {
  const today = getTodayISO();
  const calendar = useMemo(
    () =>
      buildFinancialCalendar({
        accounts: state.accounts,
        cards: state.cards,
        transactions: state.transactions,
        subscriptions: state.subscriptions,
        monthKey: selectedMonth,
        today,
      }),
    [state, selectedMonth, today]
  );

  const defaultDay =
    calendar.days.find((d) => d.isToday && d.inMonth) ??
    calendar.days.find((d) => d.inMonth);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const selected: CalendarDay | undefined =
    calendar.days.find((d) => d.date === selectedDate && d.inMonth) ??
    defaultDay;
  const gridRef = useRef<HTMLDivElement>(null);

  const mask = (formatted: string) =>
    privacyHidden ? 'R$ ••••••' : formatted;
  const signed = (cents: number) =>
    privacyHidden
      ? 'R$ ••••••'
      : `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatBRL(Math.abs(cents))}`;

  const monthHasItems = calendar.days.some(
    (d) => d.inMonth && d.items.length > 0
  );

  const focusDay = (date: string) => {
    setSelectedDate(date);
    setFocusedDate(date);
    requestAnimationFrame(() => {
      gridRef.current
        ?.querySelector<HTMLButtonElement>(`[data-date="${date}"]`)
        ?.focus();
    });
  };

  const onGridKeyDown = (event: React.KeyboardEvent) => {
    // Setas partem do dia FOCADO (quem recebeu o Tab/clique), não do
    // selecionado — tabular até outro dia e apertar seta não salta.
    const origin =
      (event.target as HTMLElement).dataset?.date ?? selected?.date;
    if (!origin) return;
    const inMonth = calendar.days.filter((d) => d.inMonth);
    const index = inMonth.findIndex((d) => d.date === origin);
    if (index < 0) return;
    const move = (delta: number) => {
      const next = inMonth[index + delta];
      if (next) {
        event.preventDefault();
        focusDay(next.date);
      }
    };
    if (event.key === 'ArrowRight') move(1);
    else if (event.key === 'ArrowLeft') move(-1);
    else if (event.key === 'ArrowDown') move(7);
    else if (event.key === 'ArrowUp') move(-7);
    else if (event.key === 'Home' && inMonth[0]) {
      event.preventDefault();
      focusDay(inMonth[0].date);
    } else if (event.key === 'End' && inMonth[inMonth.length - 1]) {
      event.preventDefault();
      focusDay(inMonth[inMonth.length - 1]!.date);
    }
  };

  const dayAriaLabel = (day: CalendarDay) => {
    const parts = [formatFullDateBR(day.date)];
    if (day.isToday) parts.push('hoje');
    if (day.items.length > 0) {
      parts.push(
        privacyHidden
          ? 'com vencimentos'
          : `${day.items.length} ${day.items.length === 1 ? 'vencimento' : 'vencimentos'}`
      );
    }
    if (day.projectedBalanceCents !== null && !privacyHidden) {
      parts.push(
        `saldo projetado ${formatBRL(day.projectedBalanceCents)}`
      );
    }
    return parts.join(', ');
  };

  const renderItem = (item: CalendarItem) => (
    <li
      key={item.id}
      className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-border-soft bg-surface-subtle px-3 py-2"
    >
      <span
        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
          privacyHidden ? 'bg-ink-faint' : MARKER_CLASS[item.kind]
        }`}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink-strong break-words">
          {item.title}
        </span>
        <span className="block text-xs text-ink-muted break-words">
          {item.detail}
          {item.overdue
            ? ` · vencido em ${formatFullDateBR(item.date)}`
            : ''}
        </span>
      </span>
      <span
        className={`font-numbers text-sm font-bold ${
          privacyHidden
            ? 'text-ink-muted'
            : item.amountCents > 0
              ? 'text-income-text'
              : item.amountCents < 0
                ? 'text-expense-text'
                : 'text-ink-muted'
        }`}
      >
        {signed(item.amountCents)}
      </span>
    </li>
  );

  const summary = [
    { label: 'A pagar no mês', cents: calendar.totals.payableCents },
    { label: 'A receber no mês', cents: calendar.totals.receivableCents },
    { label: 'Faturas no mês', cents: calendar.totals.invoiceCents },
    { label: 'Assinaturas no mês', cents: calendar.totals.subscriptionCents },
  ];

  const weeks: CalendarDay[][] = [];
  for (let i = 0; i < calendar.days.length; i += 7) {
    weeks.push(calendar.days.slice(i, i + 7));
  }
  const tabbableDate =
    focusedDate && calendar.days.some((d) => d.date === focusedDate && d.inMonth)
      ? focusedDate
      : selected?.date;

  return (
    <section className="lumen-card -mx-3.5 rounded-none border-y border-border-soft bg-card px-1 py-card shadow-card sm:mx-0 sm:rounded-panel sm:border-0 sm:p-card-lg space-y-4">
      <div className="px-2.5 sm:px-0">
        <h2 className="text-[15px] font-bold text-ink-secondary">
          Calendário financeiro
        </h2>
        <p className="text-xs text-ink-muted break-words">
          {formatMonthLabel(selectedMonth)} · vencimentos e saldo projetado
          de cada dia
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 px-2.5 sm:px-0 lg:grid-cols-4">
        {summary.map((entry) => (
          <div
            key={entry.label}
            className="rounded-card bg-surface-subtle px-3 py-2"
          >
            <p className="text-xs text-ink-muted break-words">{entry.label}</p>
            <p className="font-numbers text-base font-bold text-ink-strong">
              {mask(formatBRL(entry.cents))}
            </p>
          </div>
        ))}
      </div>

      {calendar.overdueItems.length > 0 && (
        <div className="space-y-2 px-2.5 sm:px-0">
          <h3
            className={`text-sm font-bold break-words ${
              privacyHidden ? 'text-ink-strong' : 'text-expense-text'
            }`}
          >
            Vencidos
            {privacyHidden ? '' : ` (${calendar.overdueItems.length})`}
          </h3>
          <ul className="space-y-2">{calendar.overdueItems.map(renderItem)}</ul>
        </div>
      )}

      <div
        ref={gridRef}
        role="grid"
        aria-label={`Calendário de ${formatMonthLabel(selectedMonth)}`}
        onKeyDown={onGridKeyDown}
        className="space-y-0.5 sm:space-y-1.5"
      >
        <div role="row" className="grid grid-cols-7 gap-0.5 sm:gap-1.5">
          {WEEKDAYS.map((label) => (
            <div
              key={label}
              role="columnheader"
              className="pb-1 text-center text-xs font-semibold text-ink-faint"
            >
              {label}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div
            key={week[0]?.date}
            role="row"
            className="grid grid-cols-7 gap-0.5 sm:gap-1.5"
          >
            {week.map((day) => {
              const isSelected = selected?.date === day.date;
              const kinds = [...new Set(day.items.map((i) => i.kind))];
              return (
                <button
                  key={day.date}
                  type="button"
                  role="gridcell"
                  data-date={day.date}
                  disabled={!day.inMonth}
                  tabIndex={day.inMonth && day.date === tabbableDate ? 0 : -1}
                  aria-label={dayAriaLabel(day)}
                  aria-selected={day.inMonth ? isSelected : undefined}
                  onClick={() => setSelectedDate(day.date)}
                  onFocus={() => setFocusedDate(day.date)}
                  className={`flex min-h-11 min-w-11 flex-col items-center justify-start gap-1 rounded-card px-0 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${
                    !day.inMonth
                      ? 'text-ink-faint opacity-40'
                      : isSelected
                        ? 'bg-primary text-ink-inverse'
                        : day.isToday
                          ? 'bg-accent-tint-strong font-bold text-ink-strong ring-2 ring-accent'
                          : 'text-ink-strong hover:bg-surface-subtle-hover'
                  }`}
                >
                  <span className="font-numbers font-semibold">
                    {day.dayOfMonth}
                  </span>
                  <span
                    className="flex h-1.5 items-center gap-0.5"
                    aria-hidden="true"
                  >
                    {privacyHidden
                      ? day.items.length > 0 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-ink-faint" />
                        )
                      : kinds.map((kind) => (
                          <span
                            key={kind}
                            className={`h-1.5 w-1.5 rounded-full ${MARKER_CLASS[kind]}`}
                          />
                        ))}
                  </span>
                  {day.projectedBalanceCents !== null && (
                    <span
                      className={`hidden font-numbers text-xs break-words md:block ${
                        privacyHidden
                          ? isSelected
                            ? 'text-ink-inverse'
                            : 'text-ink-faint'
                          : day.projectedBalanceCents < 0 && !isSelected
                            ? 'font-bold text-expense-text'
                            : isSelected
                              ? 'text-ink-inverse'
                              : 'text-ink-faint'
                      }`}
                      aria-hidden="true"
                    >
                      {privacyHidden
                        ? '••'
                        : formatBRL(day.projectedBalanceCents)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {!privacyHidden && (
        <ul
          className="flex flex-wrap gap-x-4 gap-y-1 px-2.5 sm:px-0"
          aria-label="Legenda"
        >
          {LEGEND.map((entry) => (
            <li
              key={entry.kind}
              className="flex items-center gap-1.5 text-xs text-ink-muted"
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${MARKER_CLASS[entry.kind]}`}
                aria-hidden="true"
              />
              {entry.label}
            </li>
          ))}
        </ul>
      )}

      {!monthHasItems ? (
        <div className="mx-2.5 rounded-panel border border-dashed border-border p-card sm:mx-0">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text-strong">
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink-strong break-words">
                Nenhum vencimento neste mês
              </p>
              <p className="mt-0.5 text-xs text-ink-muted break-words">
                Pendências, faturas e assinaturas aparecem aqui no dia do
                vencimento.
              </p>
            </div>
          </div>
        </div>
      ) : (
        selected && (
          <div className="space-y-2 px-2.5 sm:px-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 className="text-sm font-bold text-ink-strong break-words">
                {formatFullDateBR(selected.date)}
                {selected.isToday ? ' · hoje' : ''}
              </h3>
              {selected.projectedBalanceCents !== null ? (
                <p className="text-xs text-ink-muted">
                  Saldo projetado:{' '}
                  <span
                    className={`font-numbers text-sm font-bold ${
                      !privacyHidden && selected.projectedBalanceCents < 0
                        ? 'text-expense-text'
                        : 'text-ink-strong'
                    }`}
                  >
                    {mask(formatBRL(selected.projectedBalanceCents))}
                  </span>
                </p>
              ) : (
                <p className="text-xs text-ink-muted break-words">
                  {calendar.hasAccounts
                    ? 'Dia passado, sem projeção'
                    : 'Sem conta, sem projeção de saldo'}
                </p>
              )}
            </div>
            {selected.items.length === 0 ? (
              <p className="rounded-card bg-surface-subtle px-3 py-3 text-sm text-ink-muted break-words">
                Nenhum vencimento neste dia.
              </p>
            ) : (
              <ul className="space-y-2">{selected.items.map(renderItem)}</ul>
            )}
          </div>
        )
      )}
    </section>
  );
};
