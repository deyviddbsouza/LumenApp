import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'http';
import path from 'path';
import { pathToFileURL } from 'url';
import { DbHttpError, lumenDb } from './server/db.ts';
import { logError } from './server/logError.ts';
import { ensureDbInitialized, isSensitivePublicRequest } from './server/http.ts';
import {
  BODY_TOO_LARGE_MESSAGE,
  MAX_JSON_BODY_BYTES,
  apiNoStoreHeaders,
  crossSiteGuard,
  preParsedBodyLimitGuard,
  securityHeaders,
} from './server/security.ts';
import { registerAuthRoutes } from './server/routes/auth.ts';
import { registerDataRoutes } from './server/routes/data.ts';
import { registerAccountRoutes } from './server/routes/accounts.ts';
import { registerCardRoutes } from './server/routes/cards.ts';
import { registerTransactionRoutes } from './server/routes/transactions.ts';
import { registerSubscriptionRoutes } from './server/routes/subscriptions.ts';
import { registerPlanningRoutes } from './server/routes/planning.ts';
import { registerGoalRoutes } from './server/routes/goals.ts';
import { registerCategoryRoutes } from './server/routes/categories.ts';

const PORT = Number(process.env.PORT) || 3000;

export async function createApiApp(): Promise<express.Express> {
  await ensureDbInitialized();

  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  // no-store em toda /api (inclusive erros) antes de qualquer guarda
  // que possa responder: dado financeiro/auth nunca em cache de disco.
  app.use('/api', apiNoStoreHeaders);
  app.use('/api', crossSiteGuard);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isSensitivePublicRequest(req.path)) {
      res.status(404).end();
      return;
    }
    next();
  });

  // Teto de 1 MiB também para corpo já parseado pela Vercel (nesse
  // caso o express.json é pulado e o limit dele não valeria).
  app.use(preParsedBodyLimitGuard);
  app.use(express.json({ limit: MAX_JSON_BODY_BYTES }));

  // Em produção sem Postgres/REST: 503 em vez de gravar em arquivo efêmero.
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    if (lumenDb.isStorageUnavailableInProduction()) {
      res.status(503).json({
        error:
          'Serviço temporariamente indisponível. Tente novamente em instantes.',
      });
      return;
    }
    next();
  });

  registerAuthRoutes(app);
  registerDataRoutes(app);
  registerAccountRoutes(app);
  registerCardRoutes(app);
  registerTransactionRoutes(app);
  registerSubscriptionRoutes(app);
  registerPlanningRoutes(app);
  registerGoalRoutes(app);
  registerCategoryRoutes(app);

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint da API não encontrado.' });
  });

  // Error handler JSON: DbHttpError, violação de unicidade (409),
  // JSON inválido (400) e fallback 500 sem vazar detalhes internos.
  app.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const e = err as {
        code?: string;
        type?: string;
        status?: number;
        statusCode?: number;
      };
      if (err instanceof DbHttpError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      if (e?.code === '23505') {
        res.status(409).json({ error: 'Registro já existente.' });
        return;
      }
      // Corpo acima de 1 MiB em stream (body-parser): 413, não 500.
      if (
        e?.type === 'entity.too.large' ||
        e?.status === 413 ||
        e?.statusCode === 413
      ) {
        res.status(413).json({ error: BODY_TOO_LARGE_MESSAGE });
        return;
      }
      if (e?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
        res.status(400).json({ error: 'JSON inválido no corpo da requisição.' });
        return;
      }
      logError('Unhandled API error:', err);
      res.status(500).json({ error: 'Erro interno do servidor.' });
    }
  );

  return app;
}

async function startStandaloneServer() {
  const app = await createApiApp();
  const httpServer = http.createServer(app);

  /* ---------------- VITE / STATIC SERVING ---------------- */
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base === 'index.html'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[Lumen Server] Running on http://0.0.0.0:${PORT}`);
  });
}

const entryPoint = process.argv[1];
const isDirectExecution =
  !process.env.VERCEL &&
  entryPoint !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(entryPoint)).href;

if (isDirectExecution) {
  startStandaloneServer().catch((err) => {
    logError('Fatal server startup error:', err);
    process.exit(1);
  });
}
