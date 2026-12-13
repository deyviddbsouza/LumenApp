import React, { useState } from 'react';
import { Pencil, Plus, Target, Trash2 } from 'lucide-react';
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

  const totalLimit = state.budgets.reduce((s, b) => s + b.limitCents, 0);
  const totalSpent = state.budgets.reduce(
    (s, b) => s + getBudgetSpentCents(b.category, selectedMonth, state.transactions),
    0
  );

  const mask = (formatted: string) => (privacyHidden ? 'R$ ••••••' : formatted);

  return (
    <div className="lumen-stagger space-y-6 sm:space-y-8">
      {/* Category Budgets */}
      <section className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-3.5 sm:pb-4 border-b border-[#F1F5F9]">
          <div>
            <h2 className="text-[15px] font-bold text-[#334155]">
              Orçamentos de {formatMonthLabel(selectedMonth)}
            </h2>
            <p className="text-xs text-[#475569]">
              Gasto real:{' '}
              <span className="font-numbers font-semibold text-[#0F172A]">
                {mask(formatBRL(totalSpent))}
              </span>{' '}
              de{' '}
              <span className="font-numbers font-semibold text-[#0F172A]">
                {mask(formatBRL(totalLimit))}
              </span>{' '}
              definidos
            </p>
          </div>
          <button
            type="button"
            onClick={onAddBudget}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Novo orçamento</span>
          </button>
        </div>

        {state.budgets.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm font-semibold text-[#1E293B]">
              Nenhum teto de gastos definido
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Defina limites mensais por categoria para receber alertas visuais conforme suas despesas entram.
            </p>
          </div>
        ) : (
          <div className="lumen-stagger grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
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
                <div key={bud.id} className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-[#0F172A] truncate">
                        {bud.category}
                      </span>
                      <span className="text-xs text-[#475569] shrink-0">
                        ·{' '}
                        <span
                          className={
                            isOver
                              ? 'text-rose-700 font-semibold'
                              : isNear
                              ? 'text-amber-700 font-semibold'
                              : 'text-[#0F172A] font-semibold'
                          }
                        >
                          {isOver ? (
                            'Excedido'
                          ) : isNear ? (
                            'Atenção'
                          ) : (
                            <span className="font-numbers">{pct}%</span>
                          )}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      <span className="text-xs text-[#475569]">
                        <span className="font-numbers">
                          {mask(formatBRL(spentCents))}
                        </span>{' '}
                        /{' '}
                        <span className="font-numbers">
                          {mask(formatBRL(bud.limitCents))}
                        </span>
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEditBudget(bud)}
                          aria-label={`Editar orçamento ${bud.category}`}
                          className="p-1.5 sm:p-1 rounded text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteBudget(bud.id)}
                          aria-label={`Excluir orçamento ${bud.category}`}
                          className="p-1.5 sm:p-1 rounded text-[#64748B] hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="h-2.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className={`lumen-progress-bar h-full rounded-full ${
                        isOver
                          ? 'bg-rose-600'
                          : isNear
                          ? 'bg-amber-600'
                          : 'bg-[#0F172A]'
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
      <section className="space-y-3.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-[#334155]">
              Metas Financeiras
            </h2>
            <p className="text-xs text-[#475569]">
              Crie objetivos, acompanhe o progresso e registre aportes com um clique
            </p>
          </div>
          <button
            type="button"
            onClick={onAddGoal}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-amber-400 hover:bg-amber-300 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Nova meta</span>
          </button>
        </div>

        {state.goals.length === 0 ? (
          <div className="lumen-card rounded-3xl border border-dashed border-[#E2E8F0] bg-white p-6 sm:p-8 text-center">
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

              return (
                <div
                  key={goal.id}
                  className="lumen-card rounded-3xl bg-white shadow-sm shadow-slate-900/5 p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold text-[#334155] truncate">
                        {goal.title}
                      </h3>
                      <p className="mt-1 text-xs text-[#475569]">
                        Alvo: <span className="font-numbers">{formatFullDateBR(goal.targetDate)}</span>
                        {goal.monthlyTargetCents > 0 && (
                          <>
                            {' '}
                            ·{' '}
                            <span className="font-numbers">
                              {mask(formatBRL(goal.monthlyTargetCents))}
                            </span>
                            /mês
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditGoal(goal)}
                        aria-label={`Editar meta ${goal.title}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteGoal(goal.id)}
                        aria-label={`Excluir meta ${goal.title}`}
                        className="p-2 sm:p-1.5 rounded-md text-[#64748B] hover:text-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-baseline justify-between mb-2">
                      <span className="font-numbers text-lg sm:text-xl font-bold text-[#0F172A]">
                        {mask(formatBRL(goal.currentCents))}
                      </span>
                      <span className="font-numbers text-xs text-[#0F172A] font-bold">
                        {pct}%
                      </span>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                      <div
                        className="lumen-progress-bar h-full bg-[#0F172A] rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <p className="mt-2 text-xs text-[#475569]">
                      {remainingCents === 0 ? (
                        'Meta atingida!'
                      ) : (
                        <>
                          Faltam{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(remainingCents))}
                          </span>{' '}
                          para{' '}
                          <span className="font-numbers">
                            {mask(formatBRL(goal.targetCents))}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-[#F1F5F9]">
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
                        <div className="relative flex-1">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-numbers font-semibold text-[#475569]"
                          >
                            R$
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={aporteInput}
                            onChange={(e) =>
                              setAporteInput(
                                formatCurrencyInputLive(e.target.value)
                              )
                            }
                            placeholder="0,00"
                            autoFocus
                            className="w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-2.5 py-2 text-xs font-numbers text-[#0F172A] focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30"
                          />
                        </div>
                        <button
                          type="submit"
                          className="rounded-full bg-amber-400 hover:bg-amber-300 px-3 py-2 text-xs font-bold text-slate-950 cursor-pointer shrink-0"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setContributingGoalId(null)}
                          className="p-2 text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer"
                        >
                          X
                        </button>
                      </form>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() => onContributeGoal(goal.id, 5000)}
                            className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0F172A] hover:text-[#0F172A] disabled:opacity-40 py-1.5 text-[11px] font-mono font-semibold text-[#1E293B] cursor-pointer"
                          >
                            +R$ 50
                          </button>
                          <button
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() => onContributeGoal(goal.id, 10000)}
                            className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0F172A] hover:text-[#0F172A] disabled:opacity-40 py-1.5 text-[11px] font-mono font-semibold text-[#1E293B] cursor-pointer"
                          >
                            +R$ 100
                          </button>
                          <button
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() => onContributeGoal(goal.id, 50000)}
                            className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#0F172A] hover:text-[#0F172A] disabled:opacity-40 py-1.5 text-[11px] font-mono font-semibold text-[#1E293B] cursor-pointer"
                          >
                            +R$ 500
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={remainingCents === 0}
                            onClick={() => {
                              setContributingGoalId(goal.id);
                              setAporteInput('');
                            }}
                            className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] hover:bg-[#F8FAFC] disabled:opacity-40 px-3 py-2 text-xs font-semibold text-[#1E293B] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="h-3.5 w-3.5 text-[#0F172A]" aria-hidden="true" />
                            <span>Outro valor</span>
                          </button>

                          {goal.monthlyTargetCents > 0 && (
                            <button
                              type="button"
                              disabled={remainingCents === 0}
                              onClick={() =>
                                onContributeGoal(goal.id, goal.monthlyTargetCents)
                              }
                              className="flex-1 sm:flex-none rounded-full bg-amber-400 hover:bg-amber-300 disabled:opacity-40 px-3 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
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
