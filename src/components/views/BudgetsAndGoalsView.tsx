import React, { useState } from 'react';
import { Pencil, Plus, Target, Trash2 } from 'lucide-react';
import {
  getBudgetSpentCents,
  type LumenState,
} from '../../data/lumenRepository';
import type { Budget, Goal } from '../../types/lumen';
import {
  formatBRL,
  formatFullDateBR,
  formatMonthLabel,
  parseBRLInputToCents,
} from '../../utils/formatters';

interface BudgetsAndGoalsViewProps {
  state: LumenState;
  selectedMonth: string;
  onAddBudget: () => void;
  onEditBudget: (budget: Budget) => void;
  onDeleteBudget: (id: string) => void;
  onAddGoal: () => void;
  onEditGoal: (goal: Goal) => void;
  onDeleteGoal: (id: string) => void;
  onContributeGoal: (goalId: string, amountCents: number) => void;
}

export const BudgetsAndGoalsView: React.FC<BudgetsAndGoalsViewProps> = ({
  state,
  selectedMonth,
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

  const totalLimit = state.budgets.reduce((s, b) => s + b.limitCents, 0);
  const totalSpent = state.budgets.reduce(
    (s, b) => s + getBudgetSpentCents(b.category, selectedMonth, state.transactions),
    0
  );

  return (
    <div className="space-y-8">
      {/* Category Budgets */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Orçamentos de {formatMonthLabel(selectedMonth)}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Gasto real:{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                {formatBRL(totalSpent)}
              </span>{' '}
              de{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                {formatBRL(totalLimit)}
              </span>{' '}
              definidos
            </p>
          </div>
          <button
            type="button"
            onClick={onAddBudget}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Novo orçamento</span>
          </button>
        </div>

        {state.budgets.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhum teto de gastos definido
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Defina limites mensais por categoria para receber alertas visuais conforme suas despesas entram.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {state.budgets.map((bud) => {
              const spentCents = getBudgetSpentCents(
                bud.category,
                selectedMonth,
                state.transactions
              );
              const pct = Math.round(
                (spentCents / Math.max(1, bud.limitCents)) * 100
              );
              const isOver = spentCents > bud.limitCents;
              const isNear = !isOver && pct >= 85;

              return (
                <div key={bud.id} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {bud.category}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                        ·{' '}
                        <span
                          className={
                            isOver
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : isNear
                              ? 'text-amber-600 dark:text-amber-400 font-medium'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {isOver ? 'Excedido' : isNear ? 'Atenção' : `${pct}%`}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatBRL(spentCents)} / {formatBRL(bud.limitCents)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditBudget(bud)}
                        aria-label={`Editar orçamento ${bud.category}`}
                        className="p-1 rounded text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteBudget(bud.id)}
                        aria-label={`Excluir orçamento ${bud.category}`}
                        className="p-1 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isOver
                          ? 'bg-rose-500'
                          : isNear
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Financial Goals */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Metas Financeiras
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Crie objetivos, acompanhe o progresso e registre aportes
            </p>
          </div>
          <button
            type="button"
            onClick={onAddGoal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova meta</span>
          </button>
        </div>

        {state.goals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D111A] p-8 text-center">
            <Target className="h-6 w-6 text-slate-400 mx-auto mb-2" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              Nenhuma meta financeira criada
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Defina uma reserva de emergência, viagem ou objetivo patrimonial.
            </p>
            <button
              type="button"
              onClick={onAddGoal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Criar primeira meta</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {state.goals.map((goal) => {
              const pct = Math.min(
                100,
                Math.round((goal.currentCents / Math.max(1, goal.targetCents)) * 100)
              );
              const remainingCents = Math.max(0, goal.targetCents - goal.currentCents);

              return (
                <div
                  key={goal.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D111A] p-6 flex flex-col justify-between gap-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                        {goal.title}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Alvo: {formatFullDateBR(goal.targetDate)}
                        {goal.monthlyTargetCents > 0 && (
                          <>
                            {' '}
                            ·{' '}
                            <span className="font-mono tabular-nums">
                              {formatBRL(goal.monthlyTargetCents)}/mês
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label={`Editar meta ${goal.title}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-violet-600 dark:hover:text-violet-400 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        aria-label={`Excluir meta ${goal.title}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between mb-2">
                      <span className="font-mono tabular-nums text-xl font-semibold text-slate-900 dark:text-white">
                        {formatBRL(goal.currentCents)}
                      </span>
                      <span className="font-mono tabular-nums text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                        {pct}%
                      </span>
                    </div>

                    <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {remainingCents === 0
                        ? 'Meta atingida!'
                        : `Faltam ${formatBRL(remainingCents)} para ${formatBRL(goal.targetCents)}`}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80">
                    {contributingGoalId === goal.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const cents = parseBRLInputToCents(aporteInput);
                          if (cents && cents > 0) {
                            onContributeGoal(goal.id, cents);
                          }
                          setContributingGoalId(null);
                          setAporteInput('');
                        }}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={aporteInput}
                          onChange={(e) => setAporteInput(e.target.value)}
                          placeholder="Valor R$"
                          autoFocus
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white cursor-pointer shrink-0"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setContributingGoalId(null)}
                          className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          X
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={remainingCents === 0}
                          onClick={() => {
                            setContributingGoalId(goal.id);
                            setAporteInput('');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Aportar valor</span>
                        </button>

                        {goal.monthlyTargetCents > 0 && (
                          <button
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() =>
                              onContributeGoal(goal.id, goal.monthlyTargetCents)
                            }
                            className="rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 px-3 py-2 text-xs font-medium text-white transition-colors cursor-pointer whitespace-nowrap"
                          >
                            +{formatBRL(goal.monthlyTargetCents)}
                          </button>
                        )}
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
