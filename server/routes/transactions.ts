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
import {
  expandInstallments,
  isInstallmentScope,
} from '../../src/utils/installments.ts';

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
    const { installmentAmountMode, installmentScope: _scope, ...input } =
      parsed;
    // Compra parcelada: cria as linhas da parcela atual em diante,
    // ligadas por grupo — as futuras entram em fatura/planejamento.
    // Importação (bulk) NÃO expande: cada linha do extrato já é a
    // cobrança real daquele mês, e reimportar não duplica grupo.
    const group = expandInstallments({
      base: input,
      mode: installmentAmountMode ?? 'installment',
      groupId: `grp_${crypto.randomUUID()}`,
      makeId: () => `tx_${crypto.randomUUID()}`,
    });
    if (group) {
      const created = await lumenDb.createInstallmentGroup(
        req.userId!,
        group
      );
      res.status(201).json({ transaction: created[0], installments: created });
      return;
    }
    const tx: Transaction = { id: `tx_${crypto.randomUUID()}`, ...input };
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
      const {
        installmentAmountMode: _mode,
        installmentScope: _itemScope,
        ...input
      } = parsed;
      txs.push({ id: `tx_${crypto.randomUUID()}`, ...input });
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
    const { installmentAmountMode: _mode, installmentScope, ...input } =
      parsed;
    const tx: Transaction = { id: req.params.id, ...input };
    if (installmentScope && installmentScope !== 'single') {
      const saved = await lumenDb.updateTransactionScoped(
        req.userId!,
        tx,
        installmentScope
      );
      res.json({
        transaction: saved.find((t) => t.id === tx.id) ?? saved[0],
        installments: saved,
      });
      return;
    }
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
    const scope = isInstallmentScope(req.query.scope)
      ? req.query.scope
      : 'single';
    const deletedIds = await lumenDb.deleteTransactionScoped(
      req.userId!,
      req.params.id,
      scope
    );
    res.json({ ok: true, deletedIds });
  })
);

// Desfazer exclusão: limpa o soft delete e devolve a transação com o
// mesmo id (404 se não existe ou é de outro usuário).
app.post(
  '/api/transactions/:id/restore',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    // Desfazer por escopo manda os ids excluídos; sem ids, restaura só
    // a linha da rota (comportamento antigo).
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter(
          (id: unknown): id is string =>
            typeof id === 'string' && id.length > 0 && id.length <= 128
        )
      : [];
    if (ids.length > 1) {
      const restored = await lumenDb.restoreTransactions(req.userId!, ids);
      res.json({ transaction: restored[0], installments: restored });
      return;
    }
    const restored = await lumenDb.restoreTransaction(
      req.userId!,
      req.params.id
    );
    res.json(restored);
  })
);
}
