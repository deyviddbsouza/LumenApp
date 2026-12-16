import type express from 'express';
import type { Response } from 'express';
import { lumenDb } from '../db.ts';
import {
  asyncHandler,
  requireAuth,
  type AuthenticatedRequest,
} from '../http.ts';

export function registerCategoryRoutes(app: express.Express): void {
/* ---------------- CUSTOM CATEGORIES CRUD ---------------- */
app.get(
  '/api/categories',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const categories = await lumenDb.listCategories(req.userId!);
    res.json({ categories });
  })
);

app.post(
  '/api/categories',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const b = req.body ?? {};
    const saved = await lumenDb.createCategory(req.userId!, {
      name: b.name,
      kind: b.kind,
      icon: b.icon,
    });
    res.status(201).json(saved);
  })
);

app.put(
  '/api/categories/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const b = req.body ?? {};
    const saved = await lumenDb.updateCategory(req.userId!, req.params.id, {
      name: b.name,
      kind: b.kind,
      icon: b.icon,
    });
    res.json(saved);
  })
);

app.delete(
  '/api/categories/:id',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest<{ id: string }>, res: Response) => {
    const usage = await lumenDb.deleteCategory(req.userId!, req.params.id);
    res.json({ ok: true, usage });
  })
);
}
