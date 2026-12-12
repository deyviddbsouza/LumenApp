import type { IncomingMessage, ServerResponse } from 'http';
import { createApiApp } from '../server.ts';

let appPromise: ReturnType<typeof createApiApp> | null = null;

function getApp() {
  if (!appPromise) {
    appPromise = createApiApp().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await getApp();
    app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err) {
    console.error('[Lumen Vercel API] Initialization error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Erro interno ao inicializar servidor.' }));
    }
  }
}
