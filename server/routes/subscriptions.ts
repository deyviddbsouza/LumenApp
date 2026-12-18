import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { Subscription } from '../../src/types/lumen.ts';
import {
  asyncHandler,
  isNonEmptyString,
  isPositiveCents,
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';
import { loadUserRefs } from './shared.ts';
import { isSaneISODateString } from '../../src/utils/recurringOccurrences.ts';

export function registerSubscriptionRoutes(app: express.Express): void {
/* ---------------- SUBSCRIPTIONS CRUD ---------------- */
async function parseSubscriptionInput(
  userId: string,
  b: Record<string, unknown>,
  id: string
): Promise<Subscription | string> {
  if (!isNonEmptyString(b.name)) return 'Dados da assinatura inválidos.';
  if (!isPositiveCents(b.amountCents)) return 'Valor da assinatura inválido.';
  if (!isSaneISODateString(b.nextBillingDate)) return 'Data de cobrança inválida.';
  const refs = await loadUserRefs(userId);
  const cardId = isNonEmptyString(b.cardId) ? b.cardId : undefined;
  const accountId = isNonEmptyString(b.accountId) ? b.accountId : undefined;
  // Conta XOR cartão: com os dois, a ocorrência gerada debitaria
  // dos dois mundos (conta e fatura) ao mesmo tempo.
  if (cardId && accountId) {
    return 'Escolha só a conta ou só o cartão da assinatura, não os dois.';
  }
  if (cardId && !refs.cardIds.has(cardId)) return 'Cartão não encontrado.';
  if (accountId && !refs.accountIds.has(accountId)) return 'Conta não encontrada.';
  return {
    id,
    name: b.name.trim().slice(0, 80),
    category: isNonEmptyString(b.category) ? b.category.trim().slice(0, 80) : 'Assinaturas',
    amountCents: b.amountCents,
    billingCycle: b.billingCycle === 'yearly' ? 'yearly' : 'monthly',
    nextBillingDate: b.nextBillingDate,
    // Âncora só quando informada (ex.: Desfazer exclusão recria com a
    // âncora original); sem ela, o banco deriva/preserva.
    billingDay:
      typeof b.billingDay === 'number' &&
      Number.isInteger(b.billingDay) &&
      b.billingDay >= 1 &&
      b.billingDay <= 31
        ? b.billingDay
        : undefined,
    cardId,
    accountId,
    status: b.status === 'canceled' ? 'canceled' : 'active',
  };
}

app.post(
  '/api/subscriptions',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const parsed = await parseSubscriptionInput(
      req.userId!,
      req.body ?? {},
      `sub_${crypto.randomUUID()}`
    );
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertSubscription(req.userId!, parsed, false);
    res.status(201).json(saved);
  })
);

app.put(
  '/api/subscriptions/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const parsed = await parseSubscriptionInput(
      req.userId!,
      req.body ?? {},
      req.params.id
    );
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertSubscription(req.userId!, parsed, true);
    res.json(saved);
  })
);

app.patch(
  '/api/subscriptions/:id/toggle',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.toggleSubscriptionStatus(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);

app.delete(
  '/api/subscriptions/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteSubscription(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);
}
