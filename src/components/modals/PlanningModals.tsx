import { Button, IconButton } from '../ui/Button';
import {
  DiscardChangesDialog,
  UnsavedIndicator,
  useDiscardGuard,
} from '../ui/UnsavedChanges';
import React, { useEffect, useRef, useState } from 'react';
import { useModalA11y } from '../useModalA11y';
import { ModalPortal } from '../ModalPortal';
import { X } from 'lucide-react';
import type { Account, Budget, CreditCard, CustomCategory, Goal, Subscription } from '../../types/lumen';
import {
  EXPENSE_CATEGORIES,
  formatCentsToInput,
  formatCurrencyInputLive,
  formatTitleCaseBR,
  getTodayISO,
  parseBRLInputToCents,
} from '../../utils/formatters';
import { categoryNamesForKind } from '../../utils/categories';
import { TOTAL_BUDGET_CATEGORY } from '../../utils/planningInsights';

/* ---------------- BUDGET MODAL ---------------- */
interface BudgetModalProps {
  open: boolean;
  editingBudget?: Budget | null;
  /** Mês exibido: a vigência gravada ao salvar. */
  month?: string;
  existingCategories: string[];
  customCategories?: CustomCategory[];
  onClose: () => void;
  onSave: (budget: Omit<Budget, 'id'>, existingId?: string) => void;
}

export const BudgetModal: React.FC<BudgetModalProps> = ({
  open,
  editingBudget,
  month,
  existingCategories,
  customCategories,
  onClose,
  onSave,
}) => {
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0] ?? '');
  const [limitInput, setLimitInput] = useState('');
  const [rollover, setRollover] = useState(false);
  const [isTotal, setIsTotal] = useState(false);
  const [error, setError] = useState('');

  // Snapshot como abriu: fechar sujo pede confirmação de descarte;
  // limpo fecha direto e salvar chama onClose direto.
  const initialSnapshotRef = useRef<string | null>(null);
  const dirty =
    open &&
    initialSnapshotRef.current !== null &&
    initialSnapshotRef.current !== JSON.stringify([category, limitInput, rollover, isTotal]);
  const guard = useDiscardGuard({ active: open, dirty, onClose });
  const dialogRef = useModalA11y<HTMLDivElement>(open, guard.requestClose);
  const submittedRef = useRef(false);
  useEffect(() => {
    if (open) submittedRef.current = false;
  }, [open]);
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedForRef.current = null;
      initialSnapshotRef.current = null;
      return;
    }
    // Only initialize on open / item change; syncs must not reset the form.
    const initKey = editingBudget ? `edit:${editingBudget.id}` : 'new';
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;
    const initial = editingBudget
      ? {
          category:
            editingBudget.kind === 'total'
              ? (EXPENSE_CATEGORIES[0] ?? '')
              : editingBudget.category,
          limitInput: formatCentsToInput(editingBudget.limitCents),
          rollover: Boolean(editingBudget.rollover),
          isTotal: editingBudget.kind === 'total',
        }
      : {
          category:
            categoryNamesForKind(customCategories, 'expense').find(
              (c) => !existingCategories.includes(c)
            ) ??
            EXPENSE_CATEGORIES[0] ??
            '',
          limitInput: '',
          rollover: false,
          isTotal: false,
        };
    setCategory(initial.category);
    setLimitInput(initial.limitInput);
    setRollover(initial.rollover);
    setIsTotal(initial.isTotal);
    initialSnapshotRef.current = JSON.stringify(Object.values(initial));
    setError('');
  }, [open, editingBudget, existingCategories, customCategories]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;
    const limitCents = parseBRLInputToCents(limitInput);
    if (!limitCents || limitCents <= 0) {
      setError('Informe um limite mensal maior que zero.');
      return;
    }
    if (
      !isTotal &&
      existingCategories.includes(category) &&
      editingBudget?.category !== category
    ) {
      setError('Já existe um orçamento para esta categoria neste mês.');
      return;
    }
    submittedRef.current = true;
    onSave(
      {
        category: isTotal ? TOTAL_BUDGET_CATEGORY : category,
        limitCents,
        month: month ?? editingBudget?.month,
        rollover: rollover ? true : undefined,
        kind: isTotal ? 'total' : undefined,
      },
      editingBudget?.id || undefined
    );
    onClose();
  };

  return (
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-budget-title"
    >
      <div ref={dialogRef} className="w-full min-w-0 max-w-sm animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden">
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 28 28" className="h-8 w-8 shrink-0 text-accent-text-bright" fill="none" aria-hidden="true">
              <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="47 16" transform="rotate(-25 14 14)" />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
          <h2 id="modal-budget-title" className="font-display text-base sm:text-lg font-bold text-ink">
            {editingBudget ? 'Editar Orçamento' : 'Novo Orçamento'}
          </h2>
          </div>
          <IconButton
            type="button"
            onClick={guard.requestClose}
            aria-label="Fechar"
            className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <form onSubmit={handleSubmit} className="lumen-modal-form min-w-0">
          <div className="lumen-modal-scroll space-y-4">
          <div>
            <label
              htmlFor="bud-cat"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Categoria
            </label>
            <select
              id="bud-cat"
              disabled={isTotal}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            >
              {(categoryNamesForKind(customCategories, 'expense').includes(category)
                ? categoryNamesForKind(customCategories, 'expense')
                : [...categoryNamesForKind(customCategories, 'expense'), category]
              ).map((c) => (
                <option
                  key={c}
                  value={c}
                  disabled={
                    existingCategories.includes(c) &&
                    editingBudget?.category !== c
                  }
                >
                  {c}
                  {existingCategories.includes(c) &&
                  editingBudget?.category !== c
                    ? ' (já tem orçamento)'
                    : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="bud-limit"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Limite Mensal (R$)
            </label>
            <div className="relative">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
              >
                R$
              </span>
              <input
                id="bud-limit"
                enterKeyHint="done"
                type="text"
                inputMode="decimal"
                value={limitInput}
                onChange={(e) =>
                  setLimitInput(formatCurrencyInputLive(e.target.value))
                }
                placeholder="0,00"
                className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
          </div>

          <label className="flex min-h-[44px] items-center gap-3 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isTotal}
              onChange={(e) => setIsTotal(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-accent"
            />
            <span>
              Teto geral do mês
              <span className="block text-xs text-ink-muted">
                Limite para todas as despesas, independente das categorias.
              </span>
            </span>
          </label>
          <label className="flex min-h-[44px] items-center gap-3 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={rollover}
              onChange={(e) => setRollover(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-accent"
            />
            <span>
              Aproveitar a sobra do mês anterior
              <span className="block text-xs text-ink-muted">
                O que não gastar soma ao limite do mês seguinte.
              </span>
            </span>
          </label>
          <p className="text-xs text-ink-muted">
            Vale a partir do mês exibido; meses passados mantêm o limite
            que valia neles.
          </p>

          {error && <p role="alert" className="text-xs font-medium text-danger-text">{error}</p>}

          </div>

          <div className="lumen-modal-footer pt-4 border-t border-border-subtle grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3 [&>*]:min-w-0">
            <UnsavedIndicator
              show={dirty}
              className="col-span-2 sm:col-span-1 sm:mr-auto"
            />
            <Button variant="secondary" size="md"
              type="button"
              onClick={guard.requestClose}
              className="text-ink-muted"
            >
              Cancelar
            </Button>
            <Button size="md"
              type="submit"
              
            >
              Salvar
            </Button>
          </div>
        </form>
      </div>
    </div>
    <DiscardChangesDialog
      open={guard.confirmOpen}
      onContinue={guard.continueEditing}
      onDiscard={guard.discardAndClose}
    />
    </ModalPortal>
  );
};

/* ---------------- GOAL MODAL ---------------- */
interface GoalModalProps {
  open: boolean;
  editingGoal?: Goal | null;
  accounts?: Account[];
  /** Saldo atual por conta, para a base do vínculo novo. */
  accountBalances?: Map<string, number>;
  onClose: () => void;
  onSave: (goal: Omit<Goal, 'id'>, existingId?: string) => void;
}

export const GoalModal: React.FC<GoalModalProps> = ({
  open,
  editingGoal,
  accounts = [],
  accountBalances,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [targetInput, setTargetInput] = useState('');
  const [currentInput, setCurrentInput] = useState('0,00');
  const [monthlyInput, setMonthlyInput] = useState('');
  const [targetDate, setTargetDate] = useState(getTodayISO());
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [error, setError] = useState('');

  // Snapshot como abriu: fechar sujo pede confirmação de descarte;
  // limpo fecha direto e salvar chama onClose direto.
  const initialSnapshotRef = useRef<string | null>(null);
  const dirty =
    open &&
    initialSnapshotRef.current !== null &&
    initialSnapshotRef.current !== JSON.stringify([title, targetInput, currentInput, monthlyInput, targetDate, linkedAccountId]);
  const guard = useDiscardGuard({ active: open, dirty, onClose });
  const dialogRef = useModalA11y<HTMLDivElement>(open, guard.requestClose);
  const submittedRef = useRef(false);
  useEffect(() => {
    if (open) submittedRef.current = false;
  }, [open]);
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedForRef.current = null;
      initialSnapshotRef.current = null;
      return;
    }
    // Only initialize on open / item change; syncs must not reset the form.
    const initKey = editingGoal ? `edit:${editingGoal.id}` : 'new';
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;
    const initial = editingGoal
      ? {
          title: editingGoal.title,
          targetInput: formatCentsToInput(editingGoal.targetCents),
          currentInput: formatCentsToInput(editingGoal.currentCents),
          monthlyInput: formatCentsToInput(editingGoal.monthlyTargetCents),
          targetDate: editingGoal.targetDate,
          linkedAccountId: editingGoal.linkedAccountId ?? '',
        }
      : {
          title: '',
          targetInput: '',
          currentInput: '0,00',
          monthlyInput: '',
          targetDate: getTodayISO(),
          linkedAccountId: '',
        };
    setTitle(initial.title);
    setTargetInput(initial.targetInput);
    setCurrentInput(initial.currentInput);
    setMonthlyInput(initial.monthlyInput);
    setTargetDate(initial.targetDate);
    setLinkedAccountId(initial.linkedAccountId);
    initialSnapshotRef.current = JSON.stringify(Object.values(initial));
    setError('');
  }, [open, editingGoal]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;
    const targetCents = parseBRLInputToCents(targetInput);
    const currentCents = parseBRLInputToCents(currentInput) ?? 0;
    const monthlyTargetCents = parseBRLInputToCents(monthlyInput) ?? 0;

    if (!title.trim()) {
      setError('Informe o nome da meta.');
      return;
    }
    if (!targetCents || targetCents <= 0) {
      setError('Informe um valor alvo maior que zero.');
      return;
    }
    if (!targetDate) {
      setError('Informe a data alvo da meta.');
      return;
    }

    submittedRef.current = true;
    // Vínculo novo/trocado: a base é o saldo de agora, para o saldo
    // que já existia não virar progresso da meta de uma vez.
    const linkedBaselineCents = !linkedAccountId
      ? undefined
      : editingGoal?.linkedAccountId === linkedAccountId
        ? editingGoal.linkedBaselineCents
        : (accountBalances?.get(linkedAccountId) ?? 0);
    onSave(
      {
        title: title.trim(),
        targetCents,
        currentCents: Math.max(0, currentCents),
        monthlyTargetCents: Math.max(0, monthlyTargetCents),
        targetDate,
        linkedAccountId: linkedAccountId || undefined,
        linkedBaselineCents,
      },
      editingGoal?.id
    );
    onClose();
  };

  return (
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-goal-title"
    >
      <div ref={dialogRef} className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden">
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 28 28" className="h-8 w-8 shrink-0 text-accent-text-bright" fill="none" aria-hidden="true">
              <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="47 16" transform="rotate(-25 14 14)" />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
          <h2 id="modal-goal-title" className="font-display text-base sm:text-lg font-bold text-ink">
            {editingGoal ? 'Editar Meta' : 'Nova Meta Financeira'}
          </h2>
          </div>
          <IconButton
            type="button"
            onClick={guard.requestClose}
            aria-label="Fechar"
            className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <form onSubmit={handleSubmit} className="lumen-modal-form min-w-0">
          <div className="lumen-modal-scroll space-y-4">
          <div>
            <label
              htmlFor="goal-title"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Nome do Objetivo
            </label>
            <input
              id="goal-title"
              enterKeyHint="next"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setTitle((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Reserva, Viagem"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="goal-target"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Valor Alvo (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
                >
                  R$
                </span>
                <input
                  id="goal-target"
                  enterKeyHint="next"
                  type="text"
                  inputMode="decimal"
                  value={targetInput}
                  onChange={(e) =>
                    setTargetInput(formatCurrencyInputLive(e.target.value))
                  }
                  placeholder="0,00"
                  className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="goal-current"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Já Guardado (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
                >
                  R$
                </span>
                <input
                  id="goal-current"
                  enterKeyHint="next"
                  type="text"
                  inputMode="decimal"
                  value={currentInput}
                  onChange={(e) =>
                    setCurrentInput(formatCurrencyInputLive(e.target.value))
                  }
                  placeholder="0,00"
                  className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="goal-monthly"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Aporte Mensal (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
                >
                  R$
                </span>
                <input
                  id="goal-monthly"
                  enterKeyHint="next"
                  type="text"
                  inputMode="decimal"
                  value={monthlyInput}
                  onChange={(e) =>
                    setMonthlyInput(formatCurrencyInputLive(e.target.value))
                  }
                  placeholder="0,00"
                  className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                />
              </div>
            </div>
            <div>
              <label
                htmlFor="goal-date"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Data Alvo
              </label>
              <input
                id="goal-date"
                enterKeyHint="done"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
            </div>
          </div>

          {accounts.length > 0 && (
            <div>
              <label
                htmlFor="goal-linked-account"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Conta vinculada (opcional)
              </label>
              <select
                id="goal-linked-account"
                value={linkedAccountId}
                onChange={(e) => setLinkedAccountId(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              >
                <option value="">Sem vínculo</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.institution} {a.name}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                O que entrar nessa conta a partir do vínculo (aportes e
                rendimento) alimenta a meta automaticamente, sem contar
                duas vezes.
              </p>
            </div>
          )}

          {error && <p role="alert" className="text-xs font-medium text-danger-text">{error}</p>}

          </div>

          <div className="lumen-modal-footer pt-4 border-t border-border-subtle grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3 [&>*]:min-w-0">
            <UnsavedIndicator
              show={dirty}
              className="col-span-2 sm:col-span-1 sm:mr-auto"
            />
            <Button variant="secondary" size="md"
              type="button"
              onClick={guard.requestClose}
              className="text-ink-muted"
            >
              Cancelar
            </Button>
            <Button size="md"
              type="submit"
              
            >
              {editingGoal ? 'Salvar meta' : 'Criar meta'}
            </Button>
          </div>
        </form>
      </div>
    </div>
    <DiscardChangesDialog
      open={guard.confirmOpen}
      onContinue={guard.continueEditing}
      onDiscard={guard.discardAndClose}
    />
    </ModalPortal>
  );
};

/* ---------------- SUBSCRIPTION MODAL ---------------- */
interface SubscriptionModalProps {
  open: boolean;
  accounts: Account[];
  cards: CreditCard[];
  customCategories?: CustomCategory[];
  editingSub?: Subscription | null;
  onClose: () => void;
  onSave: (sub: Omit<Subscription, 'id'>, existingId?: string) => void;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  open,
  accounts,
  cards,
  customCategories,
  editingSub,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Assinaturas');
  const [amountInput, setAmountInput] = useState('');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [nextBillingDate, setNextBillingDate] = useState(getTodayISO());
  const [paymentSource, setPaymentSource] = useState('');
  const [error, setError] = useState('');

  // Snapshot como abriu: fechar sujo pede confirmação de descarte;
  // limpo fecha direto e salvar chama onClose direto.
  const initialSnapshotRef = useRef<string | null>(null);
  const dirty =
    open &&
    initialSnapshotRef.current !== null &&
    initialSnapshotRef.current !== JSON.stringify([name, category, amountInput, billingCycle, nextBillingDate, paymentSource]);
  const guard = useDiscardGuard({ active: open, dirty, onClose });
  const dialogRef = useModalA11y<HTMLDivElement>(open, guard.requestClose);
  const submittedRef = useRef(false);
  useEffect(() => {
    if (open) submittedRef.current = false;
  }, [open]);
  const initializedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedForRef.current = null;
      initialSnapshotRef.current = null;
      return;
    }
    // Only initialize on open / item change; syncs must not reset the form.
    const initKey = editingSub ? `edit:${editingSub.id}` : 'new';
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;
    const initial = editingSub
      ? {
          name: editingSub.name,
          category: editingSub.category,
          amountInput: formatCentsToInput(editingSub.amountCents),
          billingCycle: editingSub.billingCycle,
          nextBillingDate: editingSub.nextBillingDate,
          paymentSource: editingSub.cardId
            ? `card:${editingSub.cardId}`
            : editingSub.accountId
            ? `acc:${editingSub.accountId}`
            : '',
        }
      : {
          name: '',
          category: 'Assinaturas',
          amountInput: '',
          billingCycle: 'monthly' as const,
          nextBillingDate: getTodayISO(),
          paymentSource: cards[0]
            ? `card:${cards[0].id}`
            : accounts[0]
            ? `acc:${accounts[0].id}`
            : '',
        };
    setName(initial.name);
    setCategory(initial.category);
    setAmountInput(initial.amountInput);
    setBillingCycle(initial.billingCycle);
    setNextBillingDate(initial.nextBillingDate);
    setPaymentSource(initial.paymentSource);
    initialSnapshotRef.current = JSON.stringify(Object.values(initial));
    setError('');
  }, [open, editingSub, cards, accounts]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittedRef.current) return;
    const amountCents = parseBRLInputToCents(amountInput);
    if (!name.trim()) {
      setError('Informe o nome da assinatura.');
      return;
    }
    if (!amountCents || amountCents <= 0) {
      setError('Informe um valor válido.');
      return;
    }
    if (!nextBillingDate) {
      setError('Informe a data da próxima cobrança.');
      return;
    }

    const cardId = paymentSource.startsWith('card:')
      ? paymentSource.slice(5)
      : undefined;
    const accountId = paymentSource.startsWith('acc:')
      ? paymentSource.slice(4)
      : undefined;

    submittedRef.current = true;
    onSave(
      {
        name: name.trim(),
        category,
        amountCents,
        billingCycle,
        nextBillingDate,
        cardId,
        accountId,
        status: editingSub?.status ?? 'active',
      },
      editingSub?.id
    );
    onClose();
  };

  return (
    <ModalPortal>
    <div
      className="animate-backdrop-in lumen-modal-backdrop fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-scrim-60 backdrop-blur-xs p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-sub-title"
    >
      <div ref={dialogRef} className="w-full min-w-0 max-w-md animate-sheet-in lumen-modal-card rounded-sheet bg-card p-card-md sm:p-card-xl shadow-sheet max-h-[92dvh] overflow-y-auto overflow-x-hidden">
        <div className="lumen-modal-handle sm:hidden h-1.5 w-12 rounded-full bg-surface-strong" aria-hidden="true" />
        <div className="lumen-modal-header flex items-center justify-between">
          <div className="flex items-center gap-3">
            <svg viewBox="0 0 28 28" className="h-8 w-8 shrink-0 text-accent-text-bright" fill="none" aria-hidden="true">
              <circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="47 16" transform="rotate(-25 14 14)" />
              <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
            </svg>
          <h2 id="modal-sub-title" className="font-display text-base sm:text-lg font-bold text-ink">
            {editingSub ? 'Editar Assinatura' : 'Nova Assinatura'}
          </h2>
          </div>
          <IconButton
            type="button"
            onClick={guard.requestClose}
            aria-label="Fechar"
            className="text-ink-faint hover:text-ink-hover hover:bg-surface-subtle-hover"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>

        <form onSubmit={handleSubmit} className="lumen-modal-form min-w-0">
          <div className="lumen-modal-scroll space-y-4">
          <div>
            <label
              htmlFor="sub-name"
              className="block text-[13px] font-semibold text-ink-secondary mb-2"
            >
              Serviço / Assinatura
            </label>
            <input
              id="sub-name"
              enterKeyHint="next"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => setName((prev) => formatTitleCaseBR(prev))}
              placeholder="Ex: Streaming, Academia"
              className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="sub-amount"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Valor (R$)
              </label>
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-numbers font-semibold text-ink-faint"
                >
                  R$
                </span>
                <input
                  id="sub-amount"
                  enterKeyHint="next"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) =>
                    setAmountInput(formatCurrencyInputLive(e.target.value))
                  }
                  placeholder="0,00"
                  className="w-full rounded-card border border-border bg-surface-subtle pl-10 pr-4 py-3 text-base font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="sub-cycle"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Periodicidade
              </label>
              <select
                id="sub-cycle"
                value={billingCycle}
                onChange={(e) =>
                  setBillingCycle(e.target.value as 'monthly' | 'yearly')
                }
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              >
                <option value="monthly">Mensal</option>
                <option value="yearly">Anual</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 [&>*]:min-w-0">
            <div>
              <label
                htmlFor="sub-cat"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Categoria
              </label>
              <select
                id="sub-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              >
                {(categoryNamesForKind(customCategories, 'expense').includes(category)
                  ? categoryNamesForKind(customCategories, 'expense')
                  : [...categoryNamesForKind(customCategories, 'expense'), category]
                ).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sub-date"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Próxima cobrança
              </label>
              <input
                id="sub-date"
                enterKeyHint="next"
                type="date"
                value={nextBillingDate}
                onChange={(e) => setNextBillingDate(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm font-numbers text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
                Na data, o Lumen gera o lançamento como pendente e avança
                a cobrança. Data no passado gera as ocorrências atrasadas
                como pendentes.
              </p>
            </div>
          </div>

          {(cards.length > 0 || accounts.length > 0) && (
            <div>
              <label
                htmlFor="sub-source"
                className="block text-[13px] font-semibold text-ink-secondary mb-2"
              >
                Forma de pagamento
              </label>
              <select
                id="sub-source"
                value={paymentSource}
                onChange={(e) => setPaymentSource(e.target.value)}
                className="w-full rounded-card border border-border bg-surface-subtle px-4 py-3 text-sm text-ink focus:outline-none focus:border-accent-border focus:ring-2 focus:ring-accent-ring-soft"
              >
                <option value="">Não vinculada</option>
                {cards.map((c) => (
                  <option key={c.id} value={`card:${c.id}`}>
                    Cartão {c.issuer} {c.name}
                  </option>
                ))}
                {accounts.map((a) => (
                  <option key={a.id} value={`acc:${a.id}`}>
                    Conta {a.institution} {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {error && <p role="alert" className="text-xs font-medium text-danger-text">{error}</p>}

          </div>

          <div className="lumen-modal-footer pt-4 border-t border-border-subtle grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 sm:gap-3 [&>*]:min-w-0">
            <UnsavedIndicator
              show={dirty}
              className="col-span-2 sm:col-span-1 sm:mr-auto"
            />
            <Button variant="secondary" size="md"
              type="button"
              onClick={guard.requestClose}
              className="text-ink-muted"
            >
              Cancelar
            </Button>
            <Button size="md"
              type="submit"
              
            >
              {editingSub ? 'Salvar assinatura' : 'Adicionar assinatura'}
            </Button>
          </div>
        </form>
      </div>
    </div>
    <DiscardChangesDialog
      open={guard.confirmOpen}
      onContinue={guard.continueEditing}
      onDiscard={guard.discardAndClose}
    />
    </ModalPortal>
  );
};
