import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { Goal } from '../../src/types/lumen.ts';
import {
  asyncHandler,
  isBoundedCents,
  isNonEmptyString,
  isNonNegativeCents,
  isPositiveCents,
  isValidISODate,
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';

export function registerGoalRoutes(app: express.Express): void {
/* ---------------- GOALS CRUD ---------------- */
function parseGoalInput(b: Record<string, unknown>, id: string): Goal | string {
  if (!isNonEmptyString(b.title)) return 'Dados da meta inválidos.';
  if (!isPositiveCents(b.targetCents)) return 'Valor alvo da meta inválido.';
  if (!isValidISODate(b.targetDate)) return 'Data alvo da meta inválida.';
  const currentCents = b.currentCents === undefined ? 0 : b.currentCents;
  const monthlyTargetCents =
    b.monthlyTargetCents === undefined ? 0 : b.monthlyTargetCents;
  if (!isNonNegativeCents(currentCents) || !isNonNegativeCents(monthlyTargetCents)) {
    return 'Valores da meta inválidos.';
  }
  return {
    id,
    title: b.title.trim().slice(0, 80),
    targetCents: b.targetCents,
    currentCents,
    monthlyTargetCents,
    targetDate: b.targetDate,
  };
}

app.post(
  '/api/goals',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const parsed = parseGoalInput(req.body ?? {}, `goal_${crypto.randomUUID()}`);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertGoal(req.userId!, parsed, false);
    res.status(201).json(saved);
  })
);

app.put(
  '/api/goals/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const parsed = parseGoalInput(req.body ?? {}, req.params.id);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertGoal(req.userId!, parsed, true);
    res.json(saved);
  })
);

app.post(
  '/api/goals/:id/contribute',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const { amountCents } = req.body ?? {};
    // Negativo é o "Desfazer" de um aporte; o saldo da meta é
    // clampado entre 0 e o alvo na camada de dados, que devolve o
    // delta realmente aplicado para o Desfazer reverter exatamente
    // esse valor (nunca o digitado, que pode passar do que falta).
    if (!isBoundedCents(amountCents) || amountCents === 0) {
      res.status(400).json({ error: 'Valor de aporte inválido.' });
      return;
    }
    const appliedCents = await lumenDb.contributeGoal(
      req.userId!,
      req.params.id,
      amountCents
    );
    res.json({ ok: true, appliedCents });
  })
);

app.delete(
  '/api/goals/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteGoal(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);
}
