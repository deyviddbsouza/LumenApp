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
import { expandSplit } from '../../src/utils/transactionSplits.ts';
import { isSaneISODateString } from '../../src/utils/recurringOccurrences.ts';
import { isValidReconciledAt } from '../../src/utils/balanceAdjustment.ts';

/**
 * Validações de integridade que o parse compartilhado não cobre:
 * ano fora da faixa sã, reconciledAt que só quebraria no banco
 * (500) e parcela incoerente. Mensagem pt-BR, sempre 400.
 */
function validateTransactionBody(
  b: Record<string, unknown>
): string | null {
  if (b.date !== undefined && !isSaneISODateString(b.date)) {
    return 'Data do lançamento inválida.';
  }
  if (
    b.reconciledAt !== undefined &&
    b.reconciledAt !== null &&
    !isValidReconciledAt(b.reconciledAt)
  ) {
    return 'Data de conferência inválida.';
  }
  const current = b.installmentCurrent;
  const total = b.installmentTotal;
  if (current !== undefined && total === undefined) {
    return 'Parcela atual sem total de parcelas. Informe os dois ou nenhum.';
  }
  if (typeof total === 'number' && total < 2) {
    return 'Parcelas inválidas: o total precisa ser pelo menos 2.';
  }
  if (
    typeof current === 'number' &&
    typeof total === 'number' &&
    current > total
  ) {
    return 'Parcela atual maior que o total de parcelas.';
  }
  if (b.type === 'transfer' && (current !== undefined || total !== undefined)) {
    return 'Transferência não pode ser parcelada.';
  }
  return null;
}

export function registerTransactionRoutes(app: express.Express): void {
/* ---------------- TRANSACTIONS CRUD ---------------- */
app.post(
  '/api/transactions',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const bodyError = validateTransactionBody(req.body ?? {});
    if (bodyError) {
      res.status(400).json({ error: bodyError });
      return;
    }
    const refs = await loadUserRefs(req.userId!);
    const parsed = parseTransactionInput(req.body ?? {}, refs);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const {
      installmentAmountMode,
      installmentScope: _scope,
      splits,
      ...input
    } = parsed;
    // Lançamento dividido: uma linha por parte, ligadas por grupo;
    // a soma das partes já foi validada contra o total.
    const splitLines = expandSplit(
      input,
      splits,
      `split_${crypto.randomUUID()}`,
      () => `tx_${crypto.randomUUID()}`
    );
    if (splitLines) {
      const created = await lumenDb.createInstallmentGroup(
        req.userId!,
        splitLines
      );
      res.status(201).json({ transaction: created[0], installments: created });
      return;
    }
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
      const bodyError = validateTransactionBody(
        (item ?? {}) as Record<string, unknown>
      );
      if (bodyError) {
        res.status(400).json({
          error: `Um dos lançamentos do extrato é inválido: ${bodyError}`,
        });
        return;
      }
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
        splits: itemSplits,
        ...input
      } = parsed;
      if (itemSplits) {
        res.status(400).json({
          error: 'Importação não cria lançamento dividido.',
        });
        return;
      }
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
    const bodyError = validateTransactionBody(req.body ?? {});
    if (bodyError) {
      res.status(400).json({ error: bodyError });
      return;
    }
    const refs = await loadUserRefs(req.userId!);
    const parsed = parseTransactionInput(req.body ?? {}, refs);
    if (typeof parsed === 'string') {
      res.status(400).json({ error: parsed });
      return;
    }
    const {
      installmentAmountMode: _mode,
      installmentScope,
      splits,
      ...input
    } = parsed;
    // Editar divisão (ou recolher para único): substitui o grupo
    // inteiro. Sem `splits`, linha de grupo dividido não se edita
    // sozinha — a soma das partes ficaria errada em silêncio.
    const existingData = await lumenDb.getUserData(req.userId!);
    const existing = existingData.transactions.find(
      (t) => t.id === req.params.id
    );
    if (!existing) {
      res.status(404).json({ error: 'Transação não encontrada.' });
      return;
    }
    if (splits || existing.splitGroupId) {
      const groupId =
        existing.splitGroupId ?? `split_${crypto.randomUUID()}`;
      const lines = splits
        ? (expandSplit(input, splits, groupId, () => 'pending-id') ?? []).map(
            ({ id: _id, ...line }) => line
          )
        : [{ ...input, splitGroupId: undefined }];
      if (lines.length === 0) {
        res.status(400).json({ error: 'Divisão inválida.' });
        return;
      }
      const saved = await lumenDb.replaceSplitGroup(
        req.userId!,
        req.params.id,
        lines
      );
      res.json({ transaction: saved[0], installments: saved });
      return;
    }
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

app.post(
  '/api/transactions/bulk-action',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    // Teto no array cru, antes de filtrar: lista gigante nem é varrida.
    if (Array.isArray(req.body?.ids) && req.body.ids.length > 500) {
      res.status(400).json({
        error: 'Muitos lançamentos de uma vez (máximo 500).',
      });
      return;
    }
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter(
          (id: unknown): id is string =>
            typeof id === 'string' && id.length > 0 && id.length <= 128
        )
      : [];
    const action = req.body?.action;
    if (
      ids.length === 0 ||
      ids.length > 500 ||
      (action !== 'delete' &&
        action !== 'recategorize' &&
        action !== 'paid' &&
        action !== 'pending')
    ) {
      res.status(400).json({ error: 'Ação em lote inválida.' });
      return;
    }
    const category =
      typeof req.body?.category === 'string' ? req.body.category : undefined;
    const result = await lumenDb.bulkTransactionActionAtomic(
      req.userId!,
      ids,
      action,
      category
    );
    res.json({ ok: true, ...result });
  })
);

app.patch(
  '/api/transactions/:id/toggle',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    // Parte de divisão alterna o grupo inteiro (situação única).
    const data = await lumenDb.getUserData(req.userId!);
    const target = data.transactions.find((t) => t.id === req.params.id);
    if (target?.splitGroupId) {
      const members = data.transactions.filter(
        (t) => t.splitGroupId === target.splitGroupId
      );
      await lumenDb.bulkTransactionActionAtomic(
        req.userId!,
        members.map((t) => t.id),
        target.status === 'paid' ? 'pending' : 'paid'
      );
    } else {
      await lumenDb.toggleTransactionStatus(req.userId!, req.params.id);
    }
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
    // a linha da rota (comportamento antigo). Teto de 500 ids (o
    // mesmo da ação em lote que excluiu): sem teto, um restore com
    // dezenas de milhares de ids virava enxurrada de consultas.
    if (Array.isArray(req.body?.ids) && req.body.ids.length > 500) {
      res.status(400).json({
        error: 'Muitos lançamentos para restaurar de uma vez (máximo 500).',
      });
      return;
    }
    const ids: string[] = Array.isArray(req.body?.ids)
      ? [
          ...new Set<string>(
            req.body.ids.filter(
              (id: unknown): id is string =>
                typeof id === 'string' && id.length > 0 && id.length <= 128
            )
          ),
        ]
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

// Conferido com o extrato: marca/desmarca (grupo dividido inteiro).
app.patch(
  '/api/transactions/:id/reconciled',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    if (typeof req.body?.reconciled !== 'boolean') {
      res.status(400).json({ error: 'Informe se está conferido.' });
      return;
    }
    const transactions = await lumenDb.setTransactionReconciled(
      req.userId!,
      req.params.id,
      req.body.reconciled
    );
    res.json({ transactions });
  })
);
}
