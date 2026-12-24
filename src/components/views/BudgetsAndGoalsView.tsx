import { Button, IconButton } from '../ui/Button';
import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Pencil,
  PieChart,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  getAccountBalanceCents,
  type LumenState,
} from '../../data/lumenRepository';
import type { Budget, Goal } from '../../types/lumen';
import {
  formatBRL,
  formatCurrencyInputLive,
  formatFullDateBR,
  formatMonthLabel,
  parseBRLInputToCents,
} from '../../utils/formatters';
import { categoryColorStyle, categoryIcon } from '../categoryIcons';
import {
  addMonthsToKey,
  budgetLabel,
  budgetPace,
  budgetsForMonth,
  copyBudgetsFromPreviousMonth,
  goalEffectiveCurrentCents,
  goalProjection,
  sortBudgetsByRisk,
  suggestedContributions,
  unbudgetedSpending,
} from '../../utils/planningInsights';
import { getTodayISO } from '../../utils/formatters';
import { FinancialCalendarView } from './FinancialCalendarView';

interface BudgetsAndGoalsViewProps {
  state: LumenState;
  selectedMonth: string;
  privacyHidden: boolean;
  onAddBudget: () => void;
  onEditBudget: (budget: Budget) => void;
  onDeleteBudget: (id: string) => void;
  onAddGoal: () => void;
  onEditGoal: (goal: Goal) => void;
  onDeleteGoal: (id: string) => void;
  onContributeGoal: (
    goalId: string,
    amountCents: number,
    accountId?: string
  ) => void;
  onCopyBudgetsFromPreviousMonth?: (month: string) => void;
}

export const BudgetsAndGoalsView: React.FC<BudgetsAndGoalsViewProps> = ({
  state,
  selectedMonth,
  privacyHidden,
  onAddBudget,
  onEditBudget,
  onDeleteBudget,
  onAddGoal,
  onEditGoal,
  onDeleteGoal,
  onContributeGoal,
  onCopyBudgetsFromPreviousMonth,
}) => {
  // Calendário financeiro mora dentro do Planejamento (aba), sem
  // nova entrada de navegação nem duplicar destino.
  const [planningTab, setPlanningTab] = useState<'budgets' | 'calendar'>(
    'budgets'
  );
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const PLANNING_TABS = [
    { id: 'budgets', label: 'Orçamentos e metas' },
    { id: 'calendar', label: 'Calendário' },
  ] as const;
  const onTabKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = PLANNING_TABS.length - 1;
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    const tab = PLANNING_TABS[next];
    if (!tab) return;
    setPlanningTab(tab.id);
    tabRefs.current[next]?.focus();
  };
  const [contributingGoalId, setContributingGoalId] = useState<string | null>(null);
  const [aporteInput, setAporteInput] = useState('');
  const [aporteAccountId, setAporteAccountId] = useState('');
  const [aporteError, setAporteError] = useState<string | null>(null);

  // Vigentes no mês exibido: limite efetivo (com rollover), teto
  // geral separado das categorias para não contar duas vezes.
  const effectiveBudgets = budgetsForMonth(
    state.budgets,
    selectedMonth,
    state.transactions
  );
  const totalBudget = effectiveBudgets.find((e) => e.budget.kind === 'total');
  const categoryBudgets = effectiveBudgets.filter(
    (e) => e.budget.kind !== 'total'
  );
  const categoriesLimit = categoryBudgets.reduce(
    (sum, e) => sum + e.effectiveLimitCents,
    0
  );
  const categoriesSpent = categoryBudgets.reduce(
    (sum, e) => sum + e.spentCents,
    0
  );
  const totalLimit = totalBudget
    ? totalBudget.effectiveLimitCents
    : categoriesLimit;
  const totalSpent = totalBudget ? totalBudget.spentCents : categoriesSpent;
  const copyableCount = copyBudgetsFromPreviousMonth(
    state.budgets,
    selectedMonth
  ).length;
  const totalPct =
    totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const totalOver = totalSpent > totalLimit && totalLimit > 0;
  const totalRemaining = totalLimit - totalSpent;

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);
  const todayISO = getTodayISO();
  const sortedBudgets = sortBudgetsByRisk(
    effectiveBudgets.map((effective) => ({
      budget: {
        ...effective.budget,
        limitCents: effective.effectiveLimitCents,
      },
      effective,
      spentCents: effective.spentCents,
      pct:
        effective.effectiveLimitCents > 0
          ? Math.round(
              (effective.spentCents / effective.effectiveLimitCents) * 100
            )
          : 0,
      isOver: effective.spentCents > effective.effectiveLimitCents,
    }))
  );
  const unbudgeted = unbudgetedSpending(
    state.transactions,
    categoryBudgets.map((e) => e.budget),
    selectedMonth
  );

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      <div
        role="tablist"
        aria-label="Planejamento"
        className="grid grid-cols-2 gap-1 rounded-control border border-border bg-card p-1 shadow-2xs"
      >
        {PLANNING_TABS.map((tab, index) => (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[index] = el;
            }}
            id={`planning-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={planningTab === tab.id}
            aria-controls={`planning-panel-${tab.id}`}
            tabIndex={planningTab === tab.id ? 0 : -1}
            onClick={() => setPlanningTab(tab.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
            className={`min-h-11 rounded-card px-3 text-sm font-semibold break-words focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus ${
              planningTab === tab.id
                ? 'bg-primary text-ink-inverse'
                : 'text-ink-secondary hover:bg-surface-subtle-hover'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {planningTab === 'calendar' ? (
        <div
          role="tabpanel"
          id="planning-panel-calendar"
          aria-labelledby="planning-tab-calendar"
        >
          <FinancialCalendarView
            state={state}
            selectedMonth={selectedMonth}
            privacyHidden={privacyHidden}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="planning-panel-budgets"
          aria-labelledby="planning-tab-budgets"
          className="space-y-4 sm:space-y-6"
        >
      {/* Resumo do orçamento do mês */}
      <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-ink-secondary">
              Orçamento do mês
            </h2>
            <p className="text-xs text-ink-muted">
              {formatMonthLabel(selectedMonth)} · limites por categoria
            </p>
          </div>
          {copyableCount > 0 && onCopyBudgetsFromPreviousMonth && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => onCopyBudgetsFromPreviousMonth(selectedMonth)}
            >
              Copiar do mês anterior
            </Button>
          )}
        </div>

        {effectiveBudgets.length === 0 ? (
          <div className="rounded-panel border border-dashed border-border p-card sm:p-card-md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text-strong">
                  <PieChart className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-strong break-words">
                  Nenhum teto de gastos definido
                </p>
                  <p className="mt-0.5 text-xs text-ink-muted break-words">
                    Defina limites por categoria e acompanhe quanto resta.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={onAddBudget}
                className="shrink-0 self-start sm:self-center"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Criar primeiro orçamento</span>
              </Button>
            </div>
            {unbudgeted.totalCents > 0 && (
              <p className="mt-3 flex items-center gap-2 rounded-card bg-attention-tint px-4 py-3 text-xs font-medium text-ink-strong">
                <AlertTriangle className="h-4 w-4 shrink-0 text-attention-text" aria-hidden="true" />
                <span>
                  <span className="font-numbers font-bold">
                    {mask(formatBRL(unbudgeted.totalCents))}
                  </span>{' '}
                  em categorias sem orçamento neste mês
                </span>
              </p>
            )}
          </div>
        ) : (
          <>
            <div>
              <p className="text-xs text-ink-muted">Gasto até agora</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span
                  className={`font-numbers text-3xl font-bold ${
                    totalOver ? 'text-expense-text' : 'text-ink'
                  }`}
                >
                  {mask(formatBRL(totalSpent))}
                </span>
                <span className="text-sm text-ink-faint">
                  de{' '}
                  <span className="font-numbers font-semibold">
                    {mask(formatBRL(totalLimit))}
                  </span>
                </span>
              </p>
            </div>
            <div
              className="h-3 w-full rounded-full bg-surface-strong overflow-hidden"
              role="progressbar"
              aria-label="Orçamento do mês usado"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, totalPct)}
              aria-valuetext={`${totalPct}% do orçamento usado`}
            >
              <div
                className={`lumen-progress-bar h-full rounded-full ${
                  totalOver ? 'bg-expense' : 'bg-accent-strong'
                }`}
                style={{ width: `${Math.min(100, totalPct)}%` }}
              />
            </div>
            <p
              className={`text-xs font-medium ${
                totalOver ? 'text-expense-text' : 'text-ink-muted'
              }`}
            >
              {totalOver ? (
                <>
                  Passou{' '}
                  <span className="font-numbers font-semibold">
                    {mask(formatBRL(-totalRemaining))}
                  </span>{' '}
                  · <span className="font-numbers">{totalPct}%</span> usado
                </>
              ) : (
                <>
                  Restam{' '}
                  <span className="font-numbers font-semibold text-ink">
                    {mask(formatBRL(totalRemaining))}
                  </span>{' '}
                  · <span className="font-numbers">{totalPct}%</span> usado
                </>
              )}
            </p>
            {totalBudget && categoryBudgets.length > 0 && (
              <p className="text-xs text-ink-muted">
                Teto geral de{' '}
                <span className="font-numbers font-semibold">
                  {mask(formatBRL(totalBudget.effectiveLimitCents))}
                </span>{' '}
                para todas as despesas · categorias somam{' '}
                <span className="font-numbers font-semibold">
                  {mask(formatBRL(categoriesLimit))}
                </span>{' '}
                (não somam com o teto).
              </p>
            )}
          </>
        )}
      </section>

      {/* Orçamentos por categoria */}
      {effectiveBudgets.length > 0 && (
        <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold text-ink-secondary">
              Por categoria
            </h3>
            <Button
              type="button"
              onClick={onAddBudget}
              aria-label="Novo orçamento"
              
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Novo</span>
            </Button>
          </div>


          {unbudgeted.totalCents > 0 && (
            <button
              type="button"
              onClick={onAddBudget}
              className="flex w-full items-center gap-2.5 rounded-card bg-attention-tint px-4 py-3 text-left cursor-pointer"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-attention-text" aria-hidden="true" />
              <span className="text-xs font-medium text-ink-strong">
                <span className="font-numbers font-bold">
                  {mask(formatBRL(unbudgeted.totalCents))}
                </span>{' '}
                em categorias sem orçamento
                {unbudgeted.byCategory.length > 0 && (
                  <span className="text-ink-muted">
                    {' '}({unbudgeted.byCategory.slice(0, 3).map((c) => c.category).join(', ')}
                    {unbudgeted.byCategory.length > 3 ? '…' : ''})
                  </span>
                )}
                <span className="font-semibold text-attention-text"> · Definir teto</span>
              </span>
            </button>
          )}
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
            {sortedBudgets.map(({ budget: bud, effective, spentCents, pct, isOver }) => {
              const pace = budgetPace(
                spentCents,
                bud.limitCents,
                selectedMonth,
                todayISO
              );
              const isNear = pace.status === 'near';
              const remaining = bud.limitCents - spentCents;
              const CategoryIcon = categoryIcon(budgetLabel(bud), state.categories);

              return (
                <div key={bud.id} className="group space-y-2">
                  {/* Nome completo na primeira linha (sem truncar); valores e
                      restam/passou descem para a segunda, sem espremer. */}
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="lumen-cat-icon h-11 w-11 shrink-0 rounded-full flex items-center justify-center" style={categoryColorStyle(bud.category)}>
                        <CategoryIcon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <p className="min-w-0 flex-1 font-semibold text-ink break-words">
                        {budgetLabel(bud)}
                        {effective.rolloverCents > 0 && (
                          <span className="block text-xs font-medium text-ink-muted">
                            inclui{' '}
                            <span className="font-numbers">
                              {mask(formatBRL(effective.rolloverCents))}
                            </span>{' '}
                            de sobra do mês anterior
                          </span>
                        )}
                        {!effective.isExactMonth && (
                          <span className="block text-xs font-medium text-ink-faint">
                            vigente desde{' '}
                            {formatMonthLabel(
                              effective.budget.month ??
                                addMonthsToKey(selectedMonth, 0)
                            )}
                          </span>
                        )}
                      </p>
                      <span className="inline-flex items-center shrink-0">
                        <IconButton shape="rounded"
                          type="button"
                          onClick={() =>
                            onEditBudget({
                              ...effective.budget,
                              // Herdado de mês anterior: salvar cria a
                              // vigência deste mês, sem mexer no passado.
                              id: effective.isExactMonth
                                ? effective.budget.id
                                : '',
                              month: selectedMonth,
                            })
                          }
                          aria-label={`Editar orçamento ${budgetLabel(bud)}`}
                          className="text-ink-faint hover:text-ink-hover"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton shape="rounded"
                          type="button"
                          onClick={() => onDeleteBudget(bud.id)}
                          aria-label={`Excluir orçamento ${budgetLabel(bud)}`}
                          className="text-ink-faint hover:text-danger-text-hover"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="text-xs text-ink-faint whitespace-nowrap">
                        <span className="font-numbers">
                          {mask(formatBRL(spentCents))}
                        </span>{' '}
                        de{' '}
                        <span className="font-numbers">
                          {mask(formatBRL(bud.limitCents))}
                        </span>
                      </p>
                      <span
                        className={`ml-auto inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${
                          isOver
                            ? 'text-expense-text'
                            : isNear
                              ? 'text-attention-text'
                              : 'text-ink-muted'
                        }`}
                      >
                        {isOver ? (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Estourou · passou{' '}
                            <span className="font-numbers">
                              {mask(formatBRL(-remaining))}
                            </span>
                          </>
                        ) : isNear ? (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Atenção: <span className="font-numbers">{pct}%</span> usado
                          </>
                        ) : (
                          <>
                            restam{' '}
                            <span className="font-numbers">
                              {mask(formatBRL(remaining))}
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="relative">
                    <div
                      className="h-2.5 w-full rounded-full bg-surface-strong overflow-hidden"
                      role="progressbar"
                      aria-label={`Orçamento de ${budgetLabel(bud)} usado`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, pct)}
                      aria-valuetext={`${pct}% do orçamento de ${budgetLabel(bud)} usado${
                        pace.expectedPct !== null
                          ? `; esperado até hoje: ${pace.expectedPct}%`
                          : ''
                      }`}
                    >
                      <div
                        className={`lumen-progress-bar h-full rounded-full ${
                          isOver
                            ? 'bg-expense'
                            : isNear
                              ? 'bg-attention lumen-bar-attention'
                              : 'bg-accent-strong'
                        }`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    {pace.expectedPct !== null && (
                      <span
                        aria-hidden="true"
                        title={`Esperado até hoje: ${pace.expectedPct}%`}
                        className="lumen-pace-marker absolute -top-0.5 h-3.5 w-[3px] -translate-x-1/2 rounded-full"
                        style={{ left: `${Math.min(100, pace.expectedPct)}%` }}
                      />
                    )}
                  </div>
                  {pace.paceLabel && (
                    <p
                      className={`text-xs font-medium ${
                        pace.daysToExceed !== null
                          ? 'text-attention-text'
                          : 'text-ink-muted'
                      }`}
                    >
                      {pace.paceLabel}
                      {pace.expectedPct !== null && (
                        <span className="text-ink-faint">
                          {' '}· esperado até hoje:{' '}
                          <span className="font-numbers">{pace.expectedPct}%</span>
                        </span>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Metas */}
      <section className="lumen-card rounded-panel bg-card shadow-card p-card sm:p-card-lg space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-ink-secondary">Metas</h3>
            <p className="text-xs text-ink-muted">
              Acompanhe o progresso e registre aportes
            </p>
          </div>
          {/* No vazio, o CTA único fica no estado vazio abaixo;
              "+ Nova" no cabeçalho só quando já há metas. */}
          {state.goals.length > 0 && (
            <Button
              type="button"
              onClick={onAddGoal}
              aria-label="Nova meta"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Nova</span>
            </Button>
          )}
        </div>

        {state.goals.length === 0 ? (
          <div className="rounded-panel border border-dashed border-border p-card sm:p-card-md">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent-tint text-accent-text-strong">
                  <Target className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-strong break-words">
                  Nenhuma meta financeira criada
                </p>
                  <p className="mt-0.5 text-xs text-ink-muted break-words">
                    Defina uma reserva, viagem ou objetivo e registre aportes.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                onClick={onAddGoal}
                className="shrink-0 self-start sm:self-center"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Criar primeira meta</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">
            {state.goals.map((goal) => {
              const linkedAccount = goal.linkedAccountId
                ? state.accounts.find((a) => a.id === goal.linkedAccountId)
                : undefined;
              const effectiveCurrentCents = goalEffectiveCurrentCents(
                goal,
                linkedAccount
                  ? getAccountBalanceCents(linkedAccount, state.transactions)
                  : null
              );
              const goalContributions = (state.goalContributions ?? []).filter(
                (c) => c.goalId === goal.id
              );
              const pct = Math.min(
                100,
                Math.round((effectiveCurrentCents / Math.max(1, goal.targetCents)) * 100)
              );
              const remainingCents = Math.max(0, goal.targetCents - effectiveCurrentCents);
              const aporteCents =
                contributingGoalId === goal.id
                  ? parseBRLInputToCents(aporteInput)
                  : null;
              const aporteExcedeRestante =
                aporteCents !== null &&
                aporteCents > remainingCents &&
                remainingCents > 0;

              return (
                <div
                  key={goal.id}
                  className="group rounded-panel bg-surface-subtle p-card sm:p-card-md flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3">
                    <span className="h-11 w-11 shrink-0 rounded-full bg-accent-tint text-accent-text-strong flex items-center justify-center">
                      <Target className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-[15px] font-bold text-ink break-words">
                        {goal.title}
                      </h4>
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs text-ink-faint">
                        <span className="whitespace-nowrap">
                          <span className="font-numbers">
                            {mask(formatBRL(effectiveCurrentCents))}
                          </span>{' '}
                          de{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(goal.targetCents))}
                          </span>
                        </span>
                        <span className="whitespace-nowrap">
                          · <span className="font-numbers font-semibold">{pct}%</span>
                        </span>
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs text-ink-faint">
                        <span className="whitespace-nowrap">
                          Alvo:{' '}
                          <span className="font-numbers">
                            {formatFullDateBR(goal.targetDate)}
                          </span>
                        </span>
                        {goal.monthlyTargetCents > 0 && (
                          <span className="whitespace-nowrap">
                            ·{' '}
                            <span className="font-numbers">
                              {mask(formatBRL(goal.monthlyTargetCents))}
                            </span>
                            /mês
                          </span>
                        )}
                      </p>
                      {linkedAccount && (
                        <p className="mt-0.5 text-xs text-ink-faint">
                          Vinculada a {linkedAccount.institution}{' '}
                          {linkedAccount.name} · o que entrar nela alimenta
                          a meta
                        </p>
                      )}
                    </div>
                    <span className="inline-flex items-center shrink-0">
                      <IconButton shape="rounded"
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label={`Editar meta ${goal.title}`}
                        className="text-ink-faint hover:text-ink-hover"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </IconButton>
                      <IconButton shape="rounded"
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        aria-label={`Excluir meta ${goal.title}`}
                        className="text-ink-faint hover:text-danger-text-hover"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </IconButton>
                    </span>
                  </div>

                  <div>
                    <div
                      className="h-2.5 w-full rounded-full bg-surface-strong overflow-hidden"
                      role="progressbar"
                      aria-label={`Progresso da meta ${goal.title}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      aria-valuetext={`${pct}% da meta ${goal.title}`}
                    >
                      <div
                        className={`lumen-progress-bar h-full rounded-full ${
                          remainingCents === 0 ? 'bg-success-bright' : 'bg-accent-strong'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs text-ink-muted">
                      {remainingCents === 0 ? (
                        'Meta atingida!'
                      ) : (
                        <>
                          Faltam{' '}
                          <span className="font-numbers font-semibold text-ink">
                            {mask(formatBRL(remainingCents))}
                          </span>
                        </>
                      )}
                    </p>
                    {(() => {
                      const projection = goalProjection(goal, todayISO, {
                        contributions: goalContributions,
                        effectiveCurrentCents,
                      });
                      if (projection.status === 'achieved') return null;
                      return (
                        <p
                          className={`mt-1 text-xs font-medium ${
                            projection.status === 'overdue' ||
                            projection.status === 'late'
                              ? 'text-attention-text'
                              : 'text-ink-muted'
                          }`}
                        >
                          {projection.label}
                          {projection.paceSource === 'history' && (
                            <> Ritmo calculado dos seus aportes recentes.</>
                          )}
                          {projection.requiredMonthlyCents !== null &&
                            projection.status !== 'overdue' && (
                              <>
                                {' '}Necessário:{' '}
                                <span className="font-numbers font-semibold">
                                  {mask(formatBRL(projection.requiredMonthlyCents))}
                                </span>
                                /mês até o alvo.
                              </>
                            )}
                        </p>
                      );
                    })()}
                  </div>

                  <div className="pt-3 border-t border-border">
                    {contributingGoalId === goal.id ? (
                      <>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const cents = parseBRLInputToCents(aporteInput);
                          if (!cents || cents <= 0) {
                            setAporteError('Informe um valor maior que zero.');
                            return;
                          }
                          onContributeGoal(goal.id, cents, aporteAccountId || undefined);
                          setContributingGoalId(null);
                          setAporteInput('');
                          setAporteError(null);
                        }}
                        className="flex items-center gap-2"
                      >
                        <div className="relative flex-1">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-muted"
                          >
                            R$
                          </span>
                          <input
                            type="text"
                            enterKeyHint="done"
                            inputMode="decimal"
                            value={aporteInput}
                            onChange={(e) => {
                              setAporteInput(
                                formatCurrencyInputLive(e.target.value)
                              );
                              if (aporteError) setAporteError(null);
                            }}
                            placeholder="0,00"
                            aria-label="Valor do aporte"
                            aria-invalid={aporteError ? true : undefined}
                            aria-describedby={
                              aporteError
                                ? `aporte-erro-${goal.id}`
                                : aporteExcedeRestante
                                  ? `aporte-aviso-${goal.id}`
                                  : undefined
                            }
                            autoFocus
                            className="w-full rounded-full border border-border bg-card pl-8 pr-2.5 py-2 text-xs font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                          />
                        </div>
                        <Button
                          type="submit"
                          className="shrink-0"
                        >
                          Salvar
                        </Button>
                        <IconButton
                          type="button"
                          aria-label="Cancelar aporte"
                          onClick={() => {
                            setContributingGoalId(null);
                            setAporteError(null);
                          }}
                          className="text-xs text-ink-muted hover:text-ink-hover"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </IconButton>
                      </form>
                      <label className="mt-2 block text-xs font-semibold text-ink-secondary">
                        Debitar de
                        <select
                          aria-label="Conta do aporte"
                          value={aporteAccountId}
                          onChange={(e) => setAporteAccountId(e.target.value)}
                          className="mt-1 w-full rounded-card border border-border bg-card px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent-border"
                        >
                          <option value="">
                            Só registro (sem movimentar conta)
                          </option>
                          {state.accounts
                            .filter((a) => a.id !== goal.linkedAccountId)
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.institution} {a.name}
                                {goal.linkedAccountId
                                  ? ' → transfere para a vinculada'
                                  : ''}
                              </option>
                            ))}
                        </select>
                      </label>
                      {aporteError ? (
                        <p
                          id={`aporte-erro-${goal.id}`}
                          role="alert"
                          className="mt-1.5 text-xs font-medium text-danger-text"
                        >
                          {aporteError}
                        </p>
                      ) : aporteExcedeRestante ? (
                        <p
                          id={`aporte-aviso-${goal.id}`}
                          className="mt-1.5 text-xs font-medium text-attention-text"
                        >
                          Só faltam{' '}
                          <span className="font-numbers font-semibold">
                            {mask(formatBRL(remainingCents))}
                          </span>{' '}
                          — o aporte será ajustado para esse valor.
                        </p>
                      ) : null}
                      </>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-[repeat(auto-fit,minmax(72px,1fr))] gap-1.5">
                          {suggestedContributions(goal, effectiveCurrentCents).map((cents) => (
                            <Button variant="secondary"
                              key={cents}
                              type="button"
                              disabled={remainingCents === 0}
                              onClick={() => onContributeGoal(goal.id, cents)}
                              className="hover:border-accent font-numbers text-ink-strong"
                            >
                              +{formatBRL(cents)}
                            </Button>
                          ))}
                        </div>
                        <p className="text-xs text-ink-faint">
                          Valores rápidos são só registro; em Adicionar
                          valor você pode debitar de uma conta.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button variant="muted"
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() => {
                              setContributingGoalId(goal.id);
                              setAporteInput('');
                            }}
                            className="flex-1 text-ink-strong"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Adicionar valor</span>
                          </Button>
                          {goal.monthlyTargetCents > 0 && (
                            <Button
                              type="button"
                              disabled={remainingCents === 0}
                              onClick={() =>
                                onContributeGoal(goal.id, goal.monthlyTargetCents)
                              }
                              className="flex-1 font-numbers"
                            >
                              +{formatBRL(goal.monthlyTargetCents)}
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
        </div>
      )}
    </div>
  );
};
