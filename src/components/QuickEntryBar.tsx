import { Button } from './ui/Button';
import React, { useMemo, useState } from 'react';
import { CornerDownLeft, Sparkles } from 'lucide-react';
import type { Account, CreditCard, ParsedQuickEntry } from '../types/lumen';
import { formatBRL, parseNaturalEntry } from '../utils/formatters';
import { installmentAmountsCents } from '../utils/installments';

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
  const destinationAccount = parsed?.targetAccountId
    ? accounts.find((a) => a.id === parsed.targetAccountId)
    : undefined;
  const targetCard = parsed?.cardId
    ? cards.find((c) => c.id === parsed.cardId)
    : undefined;

  return (
    <div className={`lumen-card rounded-control border border-border bg-card p-3.5 sm:p-4 shadow-2xs focus-within:border-accent-border focus-within:ring-2 focus-within:ring-accent-ring-soft ${className ?? ''}`}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center lg:flex-col lg:items-stretch xl:flex-row xl:items-center gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-chip bg-ink-overlay-10 text-ink">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            {hasAccount ? (
              <input
                type="text"
                enterKeyHint="go"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Ex: Mercado 185,40"
                aria-label="Lançamento rápido por texto"
                className="w-full min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-placeholder focus:outline-none py-1"
              />
            ) : (
              // Descrição como texto (não placeholder): placeholder de
              // input é uma linha só e cortava na borda em 320/360px.
              <p className="min-w-0 flex-1 break-words py-1 text-sm text-ink-muted">
                Crie uma conta para usar os lançamentos rápidos.
              </p>
            )}
          </div>

          {!hasAccount ? (
            <Button variant="solid"
              type="button"
              onClick={onRequireAccount}
              className="w-full sm:w-auto lg:w-full xl:w-auto shrink-0"
            >
              Criar primeira conta
            </Button>
          ) : (
            <Button variant="solid"
              type="submit"
              disabled={!parsed || Boolean(parsed.warning)}
              className="w-full sm:w-auto lg:w-full xl:w-auto disabled:bg-surface-muted disabled:text-ink-disabled shrink-0"
            >
              <span>Lançar</span>
              <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>

        {text.trim() && !parsed && hasAccount && (
          <p role="status" className="pt-2 border-t border-border-subtle text-xs text-ink-faint">
            Inclua um valor para lançar — ex.: “Mercado 185,40”.
          </p>
        )}
        {parsed?.warning && hasAccount && (
          <p role="alert" className="pt-2 border-t border-border-subtle text-xs font-semibold text-expense-text">
            {parsed.warning}
          </p>
        )}
        {parsed && hasAccount && (
          <div aria-live="polite" className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 pt-2 border-t border-border-subtle text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-muted">
              <span
                className={`font-semibold ${
                  parsed.type === 'income' ? 'text-income-text' : 'text-expense-text'
                }`}
              >
                {parsed.type === 'income'
                  ? 'Receita'
                  : parsed.type === 'transfer'
                    ? 'Transferência'
                    : 'Despesa'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-ink break-words min-w-0">{parsed.title}</span>
              <span aria-hidden="true">·</span>
              <span>{parsed.category}</span>
              <span aria-hidden="true">·</span>
              <span>
                {targetCard
                  ? `Cartão ${targetCard.issuer} ${targetCard.name}`
                  : destinationAccount
                    ? `${targetAccount?.institution ?? 'Conta'} → ${destinationAccount.institution}`
                    : targetAccount?.institution ?? 'Conta'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-numbers">{parsed.dateLabel}</span>
              {parsed.status === 'pending' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Pendente</span>
                </>
              )}
              {parsed.installmentTotal && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-numbers">
                    {parsed.installmentTotal}x de{' '}
                    {formatBRL(
                      installmentAmountsCents({
                        amountCents: parsed.amountCents,
                        current: 1,
                        total: parsed.installmentTotal,
                        mode: parsed.installmentAmountMode ?? 'installment',
                      })[0] ?? parsed.amountCents
                    )}
                  </span>
                </>
              )}
              {parsed.isRecurring && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Mensal</span>
                </>
              )}
            </div>
            <span className="font-numbers font-semibold text-ink whitespace-nowrap shrink-0">
              {formatBRL(
                parsed.type === 'income'
                  ? parsed.amountCents
                  : parsed.type === 'transfer'
                    ? parsed.amountCents
                    : -parsed.amountCents,
                parsed.type !== 'transfer'
              )}
            </span>
          </div>
        )}
      </form>
    </div>
  );
};
