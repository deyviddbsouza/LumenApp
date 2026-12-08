import React, { useMemo, useState } from 'react';
import { CornerDownLeft, Sparkles } from 'lucide-react';
import type { Account, CreditCard, ParsedQuickEntry } from '../types/lumen';
import { formatBRL, parseNaturalEntry } from '../utils/formatters';

interface QuickEntryBarProps {
  accounts: Account[];
  cards: CreditCard[];
  onCommit: (entry: ParsedQuickEntry) => void;
  onRequireAccount: () => void;
}

export const QuickEntryBar: React.FC<QuickEntryBarProps> = ({
  accounts,
  cards,
  onCommit,
  onRequireAccount,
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
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-3.5 sm:p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              hasAccount
                ? "Lançamento rápido: ex. 'Mercado 185,40' ou 'Salário +5400'"
                : 'Crie uma conta para habilitar lançamentos rápidos por texto...'
            }
            aria-label="Lançamento rápido por texto"
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          {!hasAccount ? (
            <button
              type="button"
              onClick={onRequireAccount}
              className="rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Criar primeira conta
            </button>
          ) : (
            <button
              type="submit"
              disabled={!parsed}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-600 px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <span>Lançar</span>
              <CornerDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {parsed && hasAccount && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-slate-300">
              <span
                className={`font-medium ${
                  parsed.type === 'income'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {parsed.type === 'income' ? 'Receita' : 'Despesa'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-900 dark:text-white">
                {parsed.title}
              </span>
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
                  <span>{parsed.installmentTotal}x</span>
                </>
              )}
            </div>
            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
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
