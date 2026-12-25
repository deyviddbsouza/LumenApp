// Hero da Principal: saldo (estoque) + movimentação do mês (fluxo) +
// insights "Para agir". Extraído de OverviewView sem mudança visual.
import React from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Minus,
  Plus,
  TrendingDown,
  TrendingUp,
  UserCircle,
} from 'lucide-react';
import { Button, IconButton } from '../../ui/Button';
import { SECTION_LABELS } from '../../../utils/sectionLabels';
import type { AuthUser } from '../../../data/apiClient';
import {
  monthNamePt,
  type buildDashboardInsights,
  type monthResultComposition,
  type monthResultVariation,
  type pendingAccountTotalsCents,
} from '../../../utils/dashboardInsights';
import { formatBRL, formatMonthLabel } from '../../../utils/formatters';
import {
  ChristmasLights,
  ChristmasSantaHat,
  ChristmasSnow,
  ChristmasTree,
  ChristmasWreath,
} from '../../ChristmasDecor';
import {
  NewYearAvatarSparkle,
  NewYearBadge,
  NewYearFireworks,
  NewYearSparkleField,
  NewYearSparkles,
} from '../../NewYearDecor';

export interface BalanceHeroProps {
  user: AuthUser;
  firstName: string;
  accountsCount: number;
  privacyHidden: boolean;
  onTogglePrivacy: () => void;
  onNavigateProfile: () => void;
  totalBalanceCents: number;
  animatedBalanceCents: number;
  pendingTotals: ReturnType<typeof pendingAccountTotalsCents>;
  selectedMonth: string;
  onShiftMonth: (delta: number) => void;
  monthNetCents: number;
  hasVariationBase: boolean;
  resultVariation: ReturnType<typeof monthResultVariation>;
  prevMonthKey: string;
  resultComposition: ReturnType<typeof monthResultComposition>;
  monthIncomeCents: number;
  monthExpenseCents: number;
  onViewTransactionsByType: (type: 'income' | 'expense') => void;
  insights: ReturnType<typeof buildDashboardInsights>;
  hasMonthMovement: boolean;
  onOpenNewTransaction: (mode?: 'expense' | 'income' | 'card' | 'transfer') => void;
  mask: (formatted: string) => string;
}

export const BalanceHero: React.FC<BalanceHeroProps> = ({
  user,
  firstName,
  accountsCount,
  privacyHidden,
  onTogglePrivacy,
  onNavigateProfile,
  totalBalanceCents,
  animatedBalanceCents,
  pendingTotals,
  selectedMonth,
  onShiftMonth,
  monthNetCents,
  hasVariationBase,
  resultVariation,
  prevMonthKey,
  resultComposition,
  monthIncomeCents,
  monthExpenseCents,
  onViewTransactionsByType,
  insights,
  hasMonthMovement,
  onOpenNewTransaction,
  mask,
}) => {
  return (
        <section className="order-1 md:col-span-2 lumen-card relative isolate overflow-hidden rounded-panel bg-card px-5 py-6 sm:px-8 sm:py-8 shadow-card">
          {/* Enfeites de Natal (só 1–26/dez): neve leve atrás do
              conteúdo (isolate + -z-10, recortada pelo card) e fio
              de luzinhas em fluxo no topo — empurra o conteúdo,
              nunca cobre saudação, saldo nem toque. Fora da época,
              tudo null e o card fica como sempre. */}
          <ChristmasSnow variant="card" className="-z-10" />
          <ChristmasLights className="-mt-3 -mb-1" />
          {/* Enfeites de Ano Novo (só 27/dez–2/jan, quando o
              Natal sai): mesmos lugares, brilhos atrás do
              conteúdo e franja em fluxo no topo. Fora da época,
              tudo null e o card fica como sempre. */}
          <NewYearSparkleField variant="card" className="-z-10" />
          <NewYearSparkles className="-mt-3 -mb-1" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <div
                  className="h-10 w-10 rounded-full flex items-center justify-center text-on-solid text-xs font-display font-bold"
                  style={{ backgroundColor: user.avatarColor || '#0F172A' }}
                  aria-hidden="true"
                >
                  {firstName.slice(0, 1).toUpperCase()}
                </div>
                {/* Gorrinho de Natal no canto do avatar, sem cobrir
                    a inicial (só na época). */}
                <ChristmasSantaHat className="absolute -top-3 -left-1.5 h-6 w-8 -rotate-12" />
                {/* Brilho de Ano Novo no mesmo canto (só na virada). */}
                <NewYearAvatarSparkle className="absolute -top-3 -left-1.5 h-6 w-8" />
              </div>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-ink break-words">
                  <span className="break-words">Olá, {firstName}</span>
                  <ChristmasWreath className="h-6 w-6" />
                  {/* Selo da virada ao lado da saudação; em tela
                      estreita quebra pra linha de baixo, sem cortar. */}
                  <NewYearBadge />
                </p>
                <p className="text-xs text-ink-muted break-words">
                  Suas finanças em um só lugar
                </p>
              </div>
            </div>
            <IconButton
              type="button"
              onClick={() => onNavigateProfile()}
              aria-label={SECTION_LABELS.profile}
              className="text-accent-text hover:bg-accent-tint-hover"
            >
              <UserCircle className="h-6 w-6" aria-hidden="true" />
            </IconButton>
          </div>

          {/* Saldo = estoque de hoje (soma das contas). Fica separado
              da movimentação do mês (fluxo) pelo divisor abaixo: o
              seletor de mês pertence ao fluxo, não ao saldo. */}
          <div className="mt-6">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Saldo atual em contas
              </p>
              <IconButton
                type="button"
                onClick={onTogglePrivacy}
                aria-label={privacyHidden ? 'Mostrar valores' : 'Ocultar valores'}
                className="-my-2 -mr-2 text-ink-secondary hover:bg-surface-muted-hover"
              >
                {privacyHidden ? (
                  <EyeOff className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Eye className="h-5 w-5" aria-hidden="true" />
                )}
              </IconButton>
            </div>
            <p
              className={`mt-1 font-numbers text-[clamp(2rem,9.5vw,2.75rem)] sm:text-6xl lg:text-4xl xl:text-5xl font-bold tracking-tight whitespace-nowrap ${
                totalBalanceCents < 0 ? 'text-expense-text' : 'text-ink'
              }`}
            >
              <span className="sr-only">{mask(formatBRL(totalBalanceCents))}</span>
              <span aria-hidden="true">
                {mask(formatBRL(animatedBalanceCents))}
              </span>
            </p>
            <p className="mt-1.5 text-sm text-ink-muted">
              {accountsCount === 0
                ? 'Nenhuma conta cadastrada ainda'
                : `Soma de ${accountsCount} ${
                    accountsCount === 1 ? 'conta' : 'contas'
                  }`}
              {pendingTotals.expenseCents > 0 && (
                <>
                  {' · '}
                  <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                    {mask(formatBRL(pendingTotals.expenseCents))}
                  </span>{' '}
                  em despesas pendentes a pagar
                </>
              )}
              {pendingTotals.incomeCents > 0 && (
                <>
                  {' · '}
                  <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                    {mask(formatBRL(pendingTotals.incomeCents))}
                  </span>{' '}
                  a receber
                </>
              )}
            </p>
          </div>

          {/* Movimentação = fluxo do mês selecionado. */}
          <div className="mt-6 border-t border-border-subtle pt-5">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Movimentação do mês
              </p>
              <div className="-ml-2 flex items-center gap-1 sm:ml-0 sm:-mr-2">
                <IconButton
                  type="button"
                  onClick={() => onShiftMonth(-1)}
                  aria-label="Mês anterior"
                  className="text-ink-secondary hover:bg-surface-muted-hover"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </IconButton>
                <span className="min-w-[132px] text-center text-sm font-bold text-ink capitalize">
                  {formatMonthLabel(selectedMonth)}
                </span>
                <IconButton
                  type="button"
                  onClick={() => onShiftMonth(1)}
                  aria-label="Próximo mês"
                  className="text-ink-secondary hover:bg-surface-muted-hover"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </IconButton>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold text-ink">
                Resultado do mês
              </span>
              <span
                className={`font-numbers text-2xl font-bold whitespace-nowrap ${
                  monthNetCents >= 0 ? 'text-income-text' : 'text-expense-text'
                }`}
              >
                {mask(formatBRL(monthNetCents, true))}
              </span>
            </div>
            {hasVariationBase && !privacyHidden && (
              <p className="mt-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${
                    resultVariation.deltaCents > 0
                      ? 'bg-income-tint text-income-text'
                      : resultVariation.deltaCents < 0
                        ? 'bg-expense-tint text-expense-text'
                        : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {resultVariation.deltaCents > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : resultVariation.deltaCents < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {resultVariation.deltaCents === 0
                    ? `igual ao resultado de ${monthNamePt(prevMonthKey)}`
                    : `${formatBRL(resultVariation.deltaCents, true)} vs ${monthNamePt(prevMonthKey)}${
                        resultVariation.pct !== null
                          ? ` (${resultVariation.pct > 0 ? '+' : ''}${resultVariation.pct}%)`
                          : ''
                      }`}
                </span>
              </p>
            )}

            {(resultComposition.cardExpenseCents > 0 ||
              resultComposition.pendingExpenseCents > 0) && (
              <p className="mt-1.5 text-xs text-ink-muted">
                {resultComposition.cardExpenseCents > 0 && (
                  <>
                    inclui{' '}
                    <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                      {mask(formatBRL(resultComposition.cardExpenseCents))}
                    </span>{' '}
                    no cartão
                  </>
                )}
                {resultComposition.cardExpenseCents > 0 &&
                  resultComposition.pendingExpenseCents > 0 &&
                  ' · '}
                {resultComposition.pendingExpenseCents > 0 && (
                  <>
                    <span className="font-numbers font-semibold text-ink whitespace-nowrap">
                      {mask(formatBRL(resultComposition.pendingExpenseCents))}
                    </span>{' '}
                    ainda pendentes
                  </>
                )}
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onViewTransactionsByType('income')}
                aria-label="Ver receitas do mês em Transações"
                className="lumen-press flex min-w-0 flex-col items-start gap-1.5 rounded-card px-3 py-2.5 text-left hover:bg-income-tint-hover transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2"><span className="h-8 w-8 rounded-full bg-income-bright text-on-solid flex items-center justify-center shrink-0">
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs text-ink-muted">Receitas</span>
                </span>
                <span className="block max-w-full font-numbers text-sm sm:text-lg lg:text-base xl:text-lg font-bold text-income-text whitespace-nowrap">
                  {mask(formatBRL(monthIncomeCents, true))}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onViewTransactionsByType('expense')}
                aria-label="Ver despesas do mês em Transações"
                className="lumen-press flex min-w-0 flex-col items-start gap-1.5 rounded-card px-3 py-2.5 text-left hover:bg-expense-tint-hover transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2"><span className="h-8 w-8 rounded-full bg-expense-bright text-on-solid flex items-center justify-center shrink-0">
                  <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs text-ink-muted">Despesas</span>
                </span>
                <span className="block max-w-full font-numbers text-sm sm:text-lg lg:text-base xl:text-lg font-bold text-expense-text whitespace-nowrap">
                  {mask(formatBRL(-monthExpenseCents))}
                </span>
              </button>
            </div>
          </div>

          {!privacyHidden && hasMonthMovement && (
            <div className="mt-5 rounded-card bg-surface-muted px-3.5 py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                Para agir
              </p>
              {insights.length > 0 ? (
                <ul className="mt-1.5 space-y-1.5">
                  {insights.map((insight) => (
                    <li
                      key={insight.id}
                      className={`text-sm break-words ${
                        insight.tone === 'danger'
                          ? 'font-semibold text-danger-text'
                          : insight.tone === 'warning'
                            ? 'text-ink'
                            : 'text-ink-secondary'
                      }`}
                    >
                      {insight.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-sm text-ink-secondary">
                  Nada fora do ritmo neste mês.
                </p>
              )}
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-end justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => onOpenNewTransaction('expense')}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Novo lançamento
              </Button>
              <Button variant="secondary"
                type="button"
                onClick={() => onOpenNewTransaction('transfer')}
                className="text-ink-secondary"
              >
                <ArrowLeftRight className="h-4 w-4 text-accent-text" aria-hidden="true" />
                Transferir
              </Button>
            </div>
            {/* Árvore de Natal no canto do card, em fluxo ao lado
                dos botões (só na época; fora dela, null). */}
            <ChristmasTree className="-mb-3 -mr-1 h-24 w-[74px]" />
            {/* Fogos de Ano Novo no mesmo canto (só na virada). */}
            <NewYearFireworks className="-mb-3 -mr-1 h-20 w-20" />
          </div>
        </section>
  );
};
