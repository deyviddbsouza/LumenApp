import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { CreditCard } from '../../src/types/lumen.ts';
import {
  asyncHandler,
  resolveClientTodayISO,
  isNonEmptyString,
  isPositiveCents,
  isValidCents,
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';

export function registerCardRoutes(app: express.Express): void {
/* ---------------- CARDS CRUD ---------------- */
function parseCardInput(
  b: Record<string, unknown>,
  id: string
): CreditCard | string {
  if (!isNonEmptyString(b.name) || !isNonEmptyString(b.issuer)) {
    return 'Dados do cartão inválidos.';
  }
  if (!isPositiveCents(b.limitCents)) return 'Limite do cartão inválido.';
  const closingDay = b.closingDay === undefined ? 10 : b.closingDay;
  const dueDay = b.dueDay === undefined ? 17 : b.dueDay;
  if (
    !isValidCents(closingDay) || closingDay < 1 || closingDay > 31 ||
    !isValidCents(dueDay) || dueDay < 1 || dueDay > 31
  ) {
    return 'Dia de fechamento/vencimento inválido.';
  }
  return {
    id,
    name: b.name.trim().slice(0, 80),
    issuer: b.issuer.trim().slice(0, 80),
    lastFour: String(b.lastFour ?? '0000').replace(/\D/g, '').slice(-4).padStart(4, '0'),
    limitCents: b.limitCents,
    closingDay,
    dueDay,
    network: ['Mastercard', 'Visa', 'Elo', 'Amex'].includes(b.network as string)
      ? (b.network as CreditCard['network'])
      : 'Mastercard',
  };
}

app.post(
  '/api/cards',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const parsed = parseCardInput(req.body ?? {}, `card_${crypto.randomUUID()}`);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertCard(req.userId!, parsed, false);
    res.status(201).json(saved);
  })
);

app.put(
  '/api/cards/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const parsed = parseCardInput(req.body ?? {}, req.params.id);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const saved = await lumenDb.upsertCard(req.userId!, parsed, true);
    res.json(saved);
  })
);

app.delete(
  '/api/cards/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteCard(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);

// Desfazer exclusão do cartão: restaura cartão + lançamentos da
// cascata com os mesmos ids (soft delete, retenção de 30 dias).
app.post(
  '/api/cards/:id/restore',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const card = await lumenDb.restoreCard(req.userId!, req.params.id);
    res.json(card);
  })
);

app.post(
  '/api/cards/:id/pay',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const { accountId, today } = req.body ?? {};
    if (!isNonEmptyString(accountId)) {
      res.status(400).json({ error: 'Informe a conta pagadora.' });
      return;
    }
    const paymentTx = await lumenDb.payCardInvoice(
      req.userId!,
      req.params.id,
      accountId,
      // Mesmo "hoje" civil que a tela usou para exibir a fatura
      // (limitado a ±1 dia do servidor): exibido == cobrado.
      resolveClientTodayISO(today)
    );
    res.json({ ok: true, paymentTx });
  })
);
}
