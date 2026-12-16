import React, { useMemo, useState } from 'react';
import { CornerDownLeft, Sparkles } from 'lucide-react';
import type { Account, CreditCard, ParsedQuickEntry } from '../types/lumen';
import { formatBRL, parseNaturalEntry } from '../utils/formatters';

interface QuickEntryBarProps {
  accounts: Account[];
  cards: CreditCard[];
  onCommit: (entry: ParsedQuickEntry) => void;
  onRequireAccount: () => void;
  className?: string;
}

export const QuickEntryBar: React.FC<QuickEntryBarProps> = ({
  accounts,
  cards,
  onCommit,
  onRequireAccount,
  className,
}) => {
  const [text, setText] = useState('');

  const parsed = useMemo(
    () => parseNaturalEntry(text, accounts, cards),
    [text, accounts, cards]
  );

  const hasAccount = accounts.length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAccount) {
      onRequireAccount();
      return;
    }
    if (!parsed) return;
    onCommit(parsed);
    setText('');
  };

  const targetAccount = parsed
    ? accounts.find((a) => a.id === parsed.accountId)
    : undefined;
  const targetCard = parsed?.cardId
    ? cards.find((c) => c.id === parsed.cardId)
    : undefined;

  return (
    <div className={`lumen-card rounded-control border border-border bg-card p-3.5 sm:p-4 shadow-2xs focus-within:border-accent-border focus-within:ring-2 focus-within:ring-accent-ring-soft ${className ?? ''}`}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-chip bg-ink-overlay-10 text-ink">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                hasAccount
                  ? "Ex: 'Mercado 185,40' ou 'Salário +5400'"
                  : 'Crie uma conta para lançamentos rápidos...'
              }
              aria-label="Lançamento rápido por texto"
              className="w-full min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-placeholder focus:outline-none py-1"
            />
          </div>

          {!hasAccount ? (
            <button
              type="button"
              onClick={onRequireAccount}
              className="w-full sm:w-auto min-h-[40px] rounded-chip bg-primary hover:bg-primary-hover px-3.5 py-2 text-xs font-semibold text-on-solid transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Criar primeira conta
            </button>
          ) : (
            <button
              type="submit"
              disabled={!parsed}
              className="w-full sm:w-auto min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-chip bg-primary hover:bg-primary-hover disabled:bg-surface-muted disabled:text-ink-disabled px-3.5 py-2 text-xs font-semibold text-on-solid transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>Lançar</span>
              <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {text.trim() && !parsed && hasAccount && (
          <p role="status" className="pt-2 border-t border-border-subtle text-xs text-ink-faint">
            Inclua um valor para lançar — ex.: “Mercado 185,40”.
          </p>
        )}
        {parsed && hasAccount && (
          <div aria-live="polite" className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 pt-2 border-t border-border-subtle text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-muted">
              <span
                className={`font-semibold ${
                  parsed.type === 'income' ? 'text-income-text' : 'text-expense-text'
                }`}
              >
                {parsed.type === 'income' ? 'Receita' : 'Despesa'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-ink break-words min-w-0">{parsed.title}</span>
              <span aria-hidden="true">·</span>
              <span>{parsed.category}</span>
              <span aria-hidden="true">·</span>
              <span>
                {targetCard
                  ? `Cartão ${targetCard.issuer} ${targetCard.name}`
                  : targetAccount?.institution ?? 'Conta'}
              </span>
              {parsed.installmentTotal && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-numbers">{parsed.installmentTotal}x</span>
                </>
              )}
            </div>
            <span className="font-numbers font-semibold text-ink">
              {formatBRL(
                parsed.type === 'income' ? parsed.amountCents : -parsed.amountCents,
                true
              )}
            </span>
          </div>
        )}
      </form>
    </div>
  );
};
