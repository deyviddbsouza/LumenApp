import type express from 'express';
import type { Request, Response } from 'express';
import { lumenDb } from '../db.ts';
import { logError } from '../logError.ts';
import {
  requireAuth,
  requireCurrentPassword,
  type AuthenticatedRequest,
} from '../http.ts';

export function registerDataRoutes(app: express.Express): void {
/* ---------------- HEALTH CHECK ---------------- */
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    status: 'healthy',
  });
});

/* ---------------- ISOLATED FINANCIAL DATA ---------------- */
app.get('/api/data', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const data = await lumenDb.getUserData(req.userId!);
    res.json(data);
  } catch (err) {
    logError('Load data error:', err);
    res.status(500).json({ error: 'Erro ao carregar dados financeiros.' });
  }
});

app.post('/api/data/clear', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    // Igualmente destrutivo que excluir a conta (apaga todos os dados
    // financeiros de verdade): mesma reautenticação com a senha atual.
    if (
      !(await requireCurrentPassword(
        req,
        res,
        'Informe a senha atual para limpar seus dados.'
      ))
    ) {
      return;
    }
    await lumenDb.clearUserData(req.userId!);
    res.json({ ok: true });
  } catch (err) {
    logError('Clear data error:', err);
    res.status(500).json({ error: 'Erro ao limpar dados.' });
  }
});
}
