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
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';
import { loadUserRefs } from './shared.ts';
import { isSaneISODateString } from '../../src/utils/recurringOccurrences.ts';

export function registerGoalRoutes(app: express.Express): void {
/* ---------------- GOALS CRUD ---------------- */
function parseGoalInput(b: Record<string, unknown>, id: string): Goal | string {
  if (!isNonEmptyString(b.title)) return 'Dados da meta inválidos.';
  if (!isPositiveCents(b.targetCents)) return 'Valor alvo da meta inválido.';
  if (!isSaneISODateString(b.targetDate)) return 'Data alvo da meta inválida.';
  const currentCents = b.currentCents === undefined ? 0 : b.currentCents;
  const monthlyTargetCents =
    b.monthlyTargetCents === undefined ? 0 : b.monthlyTargetCents;
  if (!isNonNegativeCents(currentCents) || !isNonNegativeCents(monthlyTargetCents)) {
    return 'Valores da meta inválidos.';
  }
  if (
    b.linkedAccountId !== undefined &&
    b.linkedAccountId !== null &&
    !isNonEmptyString(b.linkedAccountId)
  ) {
    return 'Conta vinculada inválida.';
  }
  if (
    b.linkedBaselineCents !== undefined &&
    b.linkedBaselineCents !== null &&
    !isBoundedCents(b.linkedBaselineCents)
  ) {
    return 'Saldo base da conta vinculada inválido.';
  }
  return {
    id,
    title: b.title.trim().slice(0, 80),
    targetCents: b.targetCents,
    currentCents,
    monthlyTargetCents,
    targetDate: b.targetDate,
    linkedAccountId: isNonEmptyString(b.linkedAccountId)
      ? b.linkedAccountId
      : undefined,
    linkedBaselineCents:
      typeof b.linkedBaselineCents === 'number'
        ? b.linkedBaselineCents
        : undefined,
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
    if (parsed.linkedAccountId) {
      const refs = await loadUserRefs(req.userId!);
      if (!refs.accountIds.has(parsed.linkedAccountId)) {
        res.status(400).json({ error: 'Conta vinculada não encontrada.' });
        return;
      }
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
    if (parsed.linkedAccountId) {
      const refs = await loadUserRefs(req.userId!);
      if (!refs.accountIds.has(parsed.linkedAccountId)) {
        res.status(400).json({ error: 'Conta vinculada não encontrada.' });
        return;
      }
    }
    const saved = await lumenDb.upsertGoal(req.userId!, parsed, true);
    res.json(saved);
  })
);

app.post(
  '/api/goals/:id/contribute',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const { amountCents, accountId, date } = req.body ?? {};
    if (
      accountId !== undefined &&
      accountId !== null &&
      !isNonEmptyString(accountId)
    ) {
      res.status(400).json({ error: 'Conta do aporte inválida.' });
      return;
    }
    if (date !== undefined && !isSaneISODateString(date)) {
      res.status(400).json({ error: 'Data do aporte inválida.' });
      return;
    }
    // Negativo é o "Desfazer" de um aporte; o saldo da meta é
    // clampado entre 0 e o alvo na camada de dados, que devolve o
    // delta realmente aplicado para o Desfazer reverter exatamente
    // esse valor (nunca o digitado, que pode passar do que falta).
    if (!isBoundedCents(amountCents) || amountCents === 0) {
      res.status(400).json({ error: 'Valor de aporte inválido.' });
      return;
    }
    const result = await lumenDb.contributeGoal(
      req.userId!,
      req.params.id,
      amountCents,
      {
        accountId: isNonEmptyString(accountId) ? accountId : undefined,
        date: typeof date === 'string' ? date : undefined,
      }
    );
    res.json({ ok: true, ...result });
  })
);

app.post(
  '/api/goals/:id/contributions/:contributionId/undo',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string; contributionId: string }>, res: Response) => {
    const result = await lumenDb.undoGoalContribution(
      req.userId!,
      req.params.id,
      req.params.contributionId
    );
    res.json({ ok: true, ...result });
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
