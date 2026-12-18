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
    // Sync incremental: o cliente manda o ETag da última carga e,
    // se a versão barata (contagem + updated_at por tabela) não
    // mudou e não há ocorrência vencida para gerar, responde 304
    // sem baixar o histórico de novo a cada 10s. O ETag devolvido
    // é o da sonda ANTES da carga: se algo mudar durante a carga, a
    // próxima sonda difere e o cliente recarrega — nunca fica preso
    // num 304 de um estado que ele não viu.
    const probe = await lumenDb.getUserDataVersion(req.userId!);
    // no-store (não private/no-cache): o payload financeiro nunca é
    // gravado no cache de disco do navegador. O 304 segue valendo
    // porque o cliente guarda o ETag em memória e manda
    // If-None-Match manualmente — revalidação não é armazenamento.
    // (O middleware /api já manda no-store; repetir aqui protege a
    // rota se ela um dia for montada fora dele.)
    res.setHeader('Cache-Control', 'no-store');
    if (probe) {
      res.setHeader('ETag', `"${probe.version}"`);
      const clientTag = (req.headers['if-none-match'] ?? '')
        .replace(/^W\//, '')
        .replace(/"/g, '')
        .trim();
      if (!probe.generationDue && clientTag === probe.version) {
        res.status(304).end();
        return;
      }
    }
    const data = await lumenDb.getUserData(req.userId!);
    res.json(data);
  } catch (err) {
    logError('Load data error:', err);
    res.status(500).json({ error: 'Erro ao carregar dados financeiros.' });
  }
});

/*
 * Exportação completa estilo LGPD: tudo que a conta guarda, num JSON
 * só, para baixar dentro do Perfil. Perfil vem de findUserById (sem
 * password_hash) e os dados financeiros de getUserData (isolado por
 * userId; cartões só com os últimos 4 dígitos, como a UI mostra;
 * lançamentos com soft delete não entram — já foram excluídos).
 */
app.get('/api/data/export', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const [profile, data, termsAcceptance] = await Promise.all([
      lumenDb.findUserById(req.userId!),
      lumenDb.getUserData(req.userId!),
      lumenDb.getTermsAcceptance(req.userId!),
    ]);
    if (!profile) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }
    const exportedAt = new Date().toISOString();
    const payload = {
      app: 'Lumen',
      formatVersion: 1,
      exportedAt,
      profile,
      // Prova do aceite de Termos/Privacidade (nulls em conta
      // anterior ao aceite) — faz parte dos dados da conta.
      termsAcceptance,
      accounts: data.accounts,
      cards: data.cards,
      transactions: data.transactions,
      budgets: data.budgets,
      goals: data.goals,
      goalContributions: data.goalContributions ?? [],
      subscriptions: data.subscriptions,
      categories: data.categories,
    };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="lumen-dados-${exportedAt.slice(0, 10)}.json"`
    );
    // Dado pessoal completo: nunca cachear em proxy/navegador.
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    logError('Export data error:', err);
    res.status(500).json({ error: 'Erro ao exportar seus dados.' });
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
