import crypto from 'crypto';
import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import type { Transaction } from '../../src/types/lumen.ts';
import {
  asyncHandler,
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';
import { loadUserRefs, parseTransactionInput } from './shared.ts';

export function registerTransactionRoutes(app: express.Express): void {
/* ---------------- TRANSACTIONS CRUD ---------------- */
app.post(
  '/api/transactions',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const refs = await loadUserRefs(req.userId!);
    const parsed = parseTransactionInput(req.body ?? {}, refs);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const tx: Transaction = { id: `tx_${crypto.randomUUID()}`, ...parsed };
    const saved = await lumenDb.upsertTransaction(req.userId!, tx, false);
    res.status(201).json(saved);
  })
);

app.post(
  '/api/transactions/bulk',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const items = Array.isArray(req.body?.transactions)
      ? req.body.transactions
      : null;
    if (!items || items.length === 0 || items.length > 500) {
      res.status(400).json({ error: 'Envie entre 1 e 500 lançamentos para importar.' });
      return;
    }
    // Valida TODOS antes de inserir qualquer um (nada parcial).
    const refs = await loadUserRefs(req.userId!);
    const txs: Transaction[] = [];
    for (const item of items) {
      const parsed = parseTransactionInput(
        (item ?? {}) as Record<string, unknown>,
        refs
      );
      if (typeof parsed === 'string') {
        res.status(400).json({
          error: `Um dos lançamentos do extrato é inválido: ${parsed}`,
        });
        return;
      }
      txs.push({ id: `tx_${crypto.randomUUID()}`, ...parsed });
    }
    const { created, skipped } = await lumenDb.insertTransactionsBulk(
      req.userId!,
      txs
    );
    res.status(201).json({ created, skipped });
  })
);

app.put(
  '/api/transactions/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const refs = await loadUserRefs(req.userId!);
    const parsed = parseTransactionInput(req.body ?? {}, refs);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const tx: Transaction = { id: req.params.id, ...parsed };
    const saved = await lumenDb.upsertTransaction(req.userId!, tx, true);
    res.json(saved);
  })
);

app.patch(
  '/api/transactions/:id/toggle',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.toggleTransactionStatus(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);

app.delete(
  '/api/transactions/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    await lumenDb.deleteTransaction(req.userId!, req.params.id);
    res.json({ ok: true });
  })
);

// Desfazer exclusão: limpa o soft delete e devolve a transação com o
// mesmo id (404 se não existe ou é de outro usuário).
app.post(
  '/api/transactions/:id/restore',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const restored = await lumenDb.restoreTransaction(
      req.userId!,
      req.params.id
    );
    res.json(restored);
  })
);
}
