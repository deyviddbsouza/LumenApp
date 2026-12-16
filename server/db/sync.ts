import type { DbConstructor } from './base.ts';
import { withSyncAuth } from './syncAuth.ts';
import { withSyncRest } from './syncRest.ts';
import { withSyncUpsert } from './syncUpsert.ts';
import { withSyncSchema } from './syncSchema.ts';

/** Bootstrap/schema, sincronização local↔Supabase e perfil Auth (composto). */
export function withSync<TBase extends DbConstructor>(Base: TBase) {
  return withSyncSchema(withSyncUpsert(withSyncRest(withSyncAuth(Base))));
}
