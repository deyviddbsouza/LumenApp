import React, { useState } from 'react';
import { AlertTriangle, Pencil, Plus, Target, Trash2, X } from 'lucide-react';
import {
  getBudgetSpentCents,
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
import { categoryIcon } from '../categoryIcons';
import {
  budgetPace,
  goalProjection,
  sortBudgetsByRisk,
  suggestedContributions,
  unbudgetedSpending,
} from '../../utils/planningInsights';
import { getTodayISO } from '../../utils/formatters';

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
  onContributeGoal: (goalId: string, amountCents: number) => void;
}

const actionBtn =
  'min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-[#64748B] cursor-pointer';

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
}) => {
  const [contributingGoalId, setContributingGoalId] = useState<string | null>(null);
  const [aporteInput, setAporteInput] = useState('');
  const [aporteError, setAporteError] = useState<string | null>(null);

  const totalLimit = state.budgets.reduce((s, b) => s + b.limitCents, 0);
  const totalSpent = state.budgets.reduce(
    (s, b) => s + getBudgetSpentCents(b.category, selectedMonth, state.transactions),
    0
  );
  const totalPct =
    totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
  const totalOver = totalSpent > totalLimit && totalLimit > 0;
  const totalRemaining = totalLimit - totalSpent;

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);
  const todayISO = getTodayISO();
  const sortedBudgets = sortBudgetsByRisk(
    state.budgets.map((budget) => {
      const spentCents = getBudgetSpentCents(
        budget.category,
        selectedMonth,
        state.transactions
      );
      return {
        budget,
        spentCents,
        pct:
          budget.limitCents > 0
            ? Math.round((spentCents / budget.limitCents) * 100)
            : 0,
        isOver: spentCents > budget.limitCents,
      };
    })
  );
  const unbudgeted = unbudgetedSpending(
    state.transactions,
    state.budgets,
    selectedMonth
  );

  return (
    <div className="lumen-stagger space-y-4 sm:space-y-6">
      {/* Resumo do orçamento do mês */}
      <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Planejamento</h2>
            <p className="text-xs text-[#475569]">
              Orçamento de {formatMonthLabel(selectedMonth)}
            </p>
          </div>
        </div>

        {state.budgets.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhum teto de gastos definido
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Defina limites mensais por categoria para acompanhar quanto resta
              conforme suas despesas entram.
            </p>
            <button
              type="button"
              onClick={onAddBudget}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Criar primeiro orçamento</span>
            </button>
            {unbudgeted.totalCents > 0 && (
              <p className="mx-auto mt-4 flex max-w-md items-center justify-center gap-2 rounded-2xl bg-orange-50 px-4 py-3 text-xs font-medium text-[#1E293B]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-orange-700" aria-hidden="true" />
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
              <p className="text-xs text-[#475569]">Orçamento do mês</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span
                  className={`font-numbers text-3xl font-bold ${
                    totalOver ? 'text-rose-700' : 'text-[#0F172A]'
                  }`}
                >
                  {mask(formatBRL(totalSpent))}
                </span>
                <span className="text-sm text-[#64748B]">
                  de{' '}
                  <span className="font-numbers font-semibold">
                    {mask(formatBRL(totalLimit))}
                  </span>
                </span>
              </p>
            </div>
            <div
              className="h-3 w-full rounded-full bg-[#E2E8F0] overflow-hidden"
              role="progressbar"
              aria-label="Orçamento do mês usado"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, totalPct)}
              aria-valuetext={`${totalPct}% do orçamento usado`}
            >
              <div
                className={`lumen-progress-bar h-full rounded-full ${
                  totalOver ? 'bg-rose-600' : 'bg-amber-500'
                }`}
                style={{ width: `${Math.min(100, totalPct)}%` }}
              />
            </div>
            <p
              className={`text-xs font-medium ${
                totalOver ? 'text-rose-700' : 'text-[#475569]'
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
                  <span className="font-numbers font-semibold text-[#0F172A]">
                    {mask(formatBRL(totalRemaining))}
                  </span>{' '}
                  · <span className="font-numbers">{totalPct}%</span> usado
                </>
              )}
            </p>
          </>
        )}
      </section>

      {/* Orçamentos por categoria */}
      {state.budgets.length > 0 && (
        <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[15px] font-bold text-[#334155]">
              Por categoria
            </h3>
            <button
              type="button"
              onClick={onAddBudget}
              aria-label="Novo orçamento"
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Novo</span>
            </button>
          </div>


          {unbudgeted.totalCents > 0 && (
            <button
              type="button"
              onClick={onAddBudget}
              className="flex w-full items-center gap-2.5 rounded-2xl bg-orange-50 px-4 py-3 text-left cursor-pointer"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-orange-700" aria-hidden="true" />
              <span className="text-xs font-medium text-[#1E293B]">
                <span className="font-numbers font-bold">
                  {mask(formatBRL(unbudgeted.totalCents))}
                </span>{' '}
                em categorias sem orçamento
                {unbudgeted.byCategory.length > 0 && (
                  <span className="text-[#475569]">
                    {' '}({unbudgeted.byCategory.slice(0, 3).map((c) => c.category).join(', ')}
                    {unbudgeted.byCategory.length > 3 ? '…' : ''})
                  </span>
                )}
                <span className="font-semibold text-orange-700"> · Definir teto</span>
              </span>
            </button>
          )}
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
            {sortedBudgets.map(({ budget: bud, spentCents, pct, isOver }) => {
              const pace = budgetPace(
                spentCents,
                bud.limitCents,
                selectedMonth,
                todayISO
              );
              const isNear = pace.status === 'near';
              const remaining = bud.limitCents - spentCents;
              const CategoryIcon = categoryIcon(bud.category, state.categories);

              return (
                <div key={bud.id} className="group space-y-2">
                  {/* Nome completo na primeira linha (sem truncar); valores e
                      restam/passou descem para a segunda, sem espremer. */}
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="h-11 w-11 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                        <CategoryIcon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <p className="min-w-0 flex-1 font-semibold text-[#0F172A] break-words">
                        {bud.category}
                      </p>
                      <span className="inline-flex items-center shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditBudget(bud)}
                          aria-label={`Editar orçamento ${bud.category}`}
                          className={`${actionBtn} hover:text-[#0F172A]`}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteBudget(bud.id)}
                          aria-label={`Excluir orçamento ${bud.category}`}
                          className={`${actionBtn} hover:text-rose-700`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="text-xs text-[#64748B] whitespace-nowrap">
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
                            ? 'text-rose-700'
                            : isNear
                              ? 'text-orange-700'
                              : 'text-[#475569]'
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
                      className="h-2.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden"
                      role="progressbar"
                      aria-label={`Orçamento de ${bud.category} usado`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, pct)}
                      aria-valuetext={`${pct}% do orçamento de ${bud.category} usado${
                        pace.expectedPct !== null
                          ? `; esperado até hoje: ${pace.expectedPct}%`
                          : ''
                      }`}
                    >
                      <div
                        className={`lumen-progress-bar h-full rounded-full ${
                          isOver
                            ? 'bg-rose-600'
                            : isNear
                              ? 'bg-orange-600 lumen-bar-attention'
                              : 'bg-amber-500'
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
                          ? 'text-orange-700'
                          : 'text-[#475569]'
                      }`}
                    >
                      {pace.paceLabel}
                      {pace.expectedPct !== null && (
                        <span className="text-[#64748B]">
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
      <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-[#334155]">Metas</h3>
            <p className="text-xs text-[#475569]">
              Acompanhe o progresso e registre aportes
            </p>
          </div>
          <button
            type="button"
            onClick={onAddGoal}
            aria-label="Nova meta"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova</span>
          </button>
        </div>

        {state.goals.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#E2E8F0] p-6 sm:p-8 text-center">
            <Target className="h-6 w-6 text-[#64748B] mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhuma meta financeira criada
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Defina uma reserva de emergência, viagem ou objetivo patrimonial.
            </p>
            <button
              type="button"
              onClick={onAddGoal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-xs font-bold text-slate-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Criar primeira meta</span>
            </button>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-6">
            {state.goals.map((goal) => {
              const pct = Math.min(
                100,
                Math.round((goal.currentCents / Math.max(1, goal.targetCents)) * 100)
              );
              const remainingCents = Math.max(0, goal.targetCents - goal.currentCents);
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
                  className="group rounded-3xl bg-[#F8FAFC] p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start gap-3">
                    <span className="h-11 w-11 shrink-0 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
                      <Target className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-[15px] font-bold text-[#0F172A] break-words">
                        {goal.title}
                      </h4>
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs text-[#64748B]">
                        <span className="whitespace-nowrap">
                          <span className="font-numbers">
                            {mask(formatBRL(goal.currentCents))}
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
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs text-[#64748B]">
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
                    </div>
                    <span className="inline-flex items-center shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label={`Editar meta ${goal.title}`}
                        className={`${actionBtn} hover:text-[#0F172A]`}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        aria-label={`Excluir meta ${goal.title}`}
                        className={`${actionBtn} hover:text-rose-700`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  </div>

                  <div>
                    <div
                      className="h-2.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden"
                      role="progressbar"
                      aria-label={`Progresso da meta ${goal.title}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                      aria-valuetext={`${pct}% da meta ${goal.title}`}
                    >
                      <div
                        className={`lumen-progress-bar h-full rounded-full ${
                          remainingCents === 0 ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs text-[#475569]">
                      {remainingCents === 0 ? (
                        'Meta atingida!'
                      ) : (
                        <>
                          Faltam{' '}
                          <span className="font-numbers font-semibold text-[#0F172A]">
                            {mask(formatBRL(remainingCents))}
                          </span>
                        </>
                      )}
                    </p>
                    {(() => {
                      const projection = goalProjection(goal, todayISO);
                      if (projection.status === 'achieved') return null;
                      return (
                        <p
                          className={`mt-1 text-xs font-medium ${
                            projection.status === 'overdue' ||
                            projection.status === 'late'
                              ? 'text-orange-700'
                              : 'text-[#475569]'
                          }`}
                        >
                          {projection.label}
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

                  <div className="pt-3 border-t border-[#E2E8F0]">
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
                          onContributeGoal(goal.id, cents);
                          setContributingGoalId(null);
                          setAporteInput('');
                          setAporteError(null);
                        }}
                        className="flex items-center gap-2"
                      >
                        <div className="relative flex-1">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-[#475569]"
                          >
                            R$
                          </span>
                          <input
                            type="text"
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
                            className="w-full rounded-full border border-[#E2E8F0] bg-white pl-8 pr-2.5 py-2 text-xs font-numbers text-[#0F172A] focus:outline-none focus:border-amber-700 focus:ring-2 focus:ring-amber-700/30"
                          />
                        </div>
                        <button
                          type="submit"
                          className="min-h-[40px] rounded-full bg-amber-400 hover:bg-amber-300 px-3 py-2 text-xs font-bold text-slate-950 cursor-pointer shrink-0"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          aria-label="Cancelar aporte"
                          onClick={() => {
                            setContributingGoalId(null);
                            setAporteError(null);
                          }}
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-full text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer shrink-0"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </form>
                      {aporteError ? (
                        <p
                          id={`aporte-erro-${goal.id}`}
                          role="alert"
                          className="mt-1.5 text-xs font-medium text-rose-700"
                        >
                          {aporteError}
                        </p>
                      ) : aporteExcedeRestante ? (
                        <p
                          id={`aporte-aviso-${goal.id}`}
                          className="mt-1.5 text-xs font-medium text-orange-700"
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
                          {suggestedContributions(goal).map((cents) => (
                            <button
                              key={cents}
                              type="button"
                              disabled={remainingCents === 0}
                              onClick={() => onContributeGoal(goal.id, cents)}
                              className="min-h-[40px] rounded-full border border-[#E2E8F0] bg-white hover:border-amber-400 disabled:opacity-40 px-1 py-1.5 text-xs font-numbers font-semibold whitespace-nowrap text-[#1E293B] cursor-pointer"
                            >
                              +{formatBRL(cents)}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() => {
                              setContributingGoalId(goal.id);
                              setAporteInput('');
                            }}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-full bg-[#E2E8F0]/70 hover:bg-[#E2E8F0] disabled:opacity-40 px-3 py-2 text-xs font-semibold text-[#1E293B] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Adicionar valor</span>
                          </button>
                          {goal.monthlyTargetCents > 0 && (
                            <button
                              type="button"
                              disabled={remainingCents === 0}
                              onClick={() =>
                                onContributeGoal(goal.id, goal.monthlyTargetCents)
                              }
                              className="flex-1 min-h-[40px] rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-40 px-3 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap font-numbers"
                            >
                              +{formatBRL(goal.monthlyTargetCents)}
                            </button>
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
  );
};
