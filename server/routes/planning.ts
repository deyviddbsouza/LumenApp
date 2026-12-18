import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { Budget } from '../../src/types/lumen.ts';
import {
  copyBudgetsFromPreviousMonth,
  TOTAL_BUDGET_CATEGORY,
} from '../../src/utils/planningInsights.ts';
import { isSaneMonthKey } from '../../src/utils/recurringOccurrences.ts';
import {
  asyncHandler,
  isNonEmptyString,
  isPositiveCents,
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';

export function registerPlanningRoutes(app: express.Express): void {
/* ---------------- BUDGETS CRUD ---------------- */
function parseBudgetInput(
  b: Record<string, unknown>,
  id: string
): Budget | string {
  if (!isPositiveCents(b.limitCents)) return 'Limite do orçamento inválido.';
  const kind = b.kind === 'total' ? 'total' : 'category';
  if (kind === 'category' && !isNonEmptyString(b.category)) {
    return 'Dados do orçamento inválidos.';
  }
  if (
    kind === 'category' &&
    (b.category as string).trim() === TOTAL_BUDGET_CATEGORY
  ) {
    return 'Dados do orçamento inválidos.';
  }
  if (b.month !== undefined && !isSaneMonthKey(b.month)) {
    return 'Mês de vigência inválido.';
  }
  if (b.rollover !== undefined && typeof b.rollover !== 'boolean') {
    return 'Dados do orçamento inválidos.';
  }
  return {
    id,
    category:
      kind === 'total'
        ? TOTAL_BUDGET_CATEGORY
        : (b.category as string).trim().slice(0, 80),
    limitCents: b.limitCents,
    month: (b.month as string | undefined) ??
      new Date().toISOString().slice(0, 7),
    rollover: b.rollover === true ? true : undefined,
    kind: kind === 'total' ? 'total' : undefined,
  };
}

app.post(
  '/api/budgets',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const parsed = parseBudgetInput(req.body ?? {}, `bud_${crypto.randomUUID()}`);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertBudget(req.userId!, parsed, false);
    res.status(201).json(saved);
  })
);

app.put(
  '/api/budgets/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const parsed = parseBudgetInput(req.body ?? {}, req.params.id);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertBudget(req.userId!, parsed, true);
    res.json(saved);
  })
);

app.post(
  '/api/budgets/copy-previous',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const month = (req.body ?? {}).month;
    if (!isSaneMonthKey(month)) {
      res.status(400).json({ error: 'Mês de destino inválido.' });
      return;
    }
    const data = await lumenDb.getUserData(req.userId!);
    const inputs = copyBudgetsFromPreviousMonth(data.budgets, month);
    const result = await lumenDb.copyBudgetsFromPreviousMonth(
      req.userId!,
      month,
      inputs
    );
    res.status(201).json(result);
  })
);

app.delete(
  '/api/budgets/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteBudget(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);
}
