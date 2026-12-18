import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { Account } from '../../src/types/lumen.ts';
import {
  asyncHandler,
  isBoundedCents,
  isNonEmptyString,
  requireAuth,
  resolveClientTodayISO,
  type AuthenticatedRequest,
} from '../http.ts';
import { isValidBalanceAdjustmentDate } from '../../src/utils/balanceAdjustment.ts';

export function registerAccountRoutes(app: express.Express): void {
/* ---------------- ACCOUNTS CRUD ---------------- */
app.post(
  '/api/accounts',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    if (
      !isNonEmptyString(b.name) ||
      !isNonEmptyString(b.institution) ||
      !isBoundedCents(b.initialBalanceCents)
    ) {
      res.status(400).json({ error: 'Dados da conta inválidos.' });
      return;
    }
    const account: Account = {
      id: `acc_${crypto.randomUUID()}`,
      name: b.name.trim().slice(0, 80),
      institution: b.institution.trim().slice(0, 80),
      kind: ['checking', 'savings', 'investment', 'wallet'].includes(b.kind) ? b.kind : 'checking',
      initialBalanceCents: b.initialBalanceCents,
      yieldLabel: isNonEmptyString(b.yieldLabel) ? b.yieldLabel.trim().slice(0, 80) : undefined,
    };
    const saved = await lumenDb.upsertAccount(req.userId!, account, false);
    res.status(201).json(saved);
  })
);

app.put(
  '/api/accounts/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const b = req.body ?? {};
    if (
      !isNonEmptyString(b.name) ||
      !isNonEmptyString(b.institution) ||
      !isBoundedCents(b.initialBalanceCents)
    ) {
      res.status(400).json({ error: 'Dados da conta inválidos.' });
      return;
    }
    const account: Account = {
      id: req.params.id,
      name: b.name.trim().slice(0, 80),
      institution: b.institution.trim().slice(0, 80),
      kind: ['checking', 'savings', 'investment', 'wallet'].includes(b.kind) ? b.kind : 'checking',
      initialBalanceCents: b.initialBalanceCents,
      yieldLabel: isNonEmptyString(b.yieldLabel) ? b.yieldLabel.trim().slice(0, 80) : undefined,
    };
    const saved = await lumenDb.upsertAccount(req.userId!, account, true);
    res.json(saved);
  })
);

app.delete(
  '/api/accounts/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteAccount(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);

// Desfazer exclusão da conta: restaura conta + lançamentos da
// cascata com os mesmos ids (soft delete, retenção de 30 dias).
app.post(
  '/api/accounts/:id/restore',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const account = await lumenDb.restoreAccount(req.userId!, req.params.id);
    res.json(account);
  })
);

// Ajuste de saldo: lançamento datado "Ajuste de saldo" pela
// diferença até o alvo (não reescreve o saldo inicial).
app.post(
  '/api/accounts/:id/adjust-balance',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const b = req.body ?? {};
    if (!isBoundedCents(b.targetBalanceCents)) {
      res.status(400).json({ error: 'Saldo alvo inválido.' });
      return;
    }
    // Data informada inválida é 400, não um ajuste silencioso
    // para hoje: o lançamento datado precisa ser o que foi pedido.
    if (b.date !== undefined && !isValidBalanceAdjustmentDate(b.date)) {
      res.status(400).json({ error: 'Data do ajuste de saldo inválida.' });
      return;
    }
    const date =
      b.date !== undefined ? b.date : resolveClientTodayISO(b.today);
    const result = await lumenDb.adjustAccountBalance(
      req.userId!,
      req.params.id,
      b.targetBalanceCents,
      date
    );
    res.json(result);
  })
);
}
