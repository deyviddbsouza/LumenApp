import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { Budget } from '../../src/types/lumen.ts';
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
  if (!isNonEmptyString(b.category)) return 'Dados do orçamento inválidos.';
  if (!isPositiveCents(b.limitCents)) return 'Limite do orçamento inválido.';
  return {
    id,
    category: b.category.trim().slice(0, 80),
    limitCents: b.limitCents,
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

app.delete(
  '/api/budgets/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteBudget(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);
}
