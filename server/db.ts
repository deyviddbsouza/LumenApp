/**
 * Fachada da camada de banco. A implementação vive em server/db/*
 * (repositórios por entidade + conexão/sync/local), compostos sobre
 * um estado único (DbBase). As rotas importam só daqui, como antes.
 */
import { DbBase } from './db/base.ts';
import { withConnection } from './db/connection.ts';
import { withSync } from './db/sync.ts';
import { withLocalStore } from './db/localStore.ts';
import { withUsers } from './db/users.ts';
import { withData } from './db/data.ts';
import { withAccounts } from './db/accounts.ts';
import { withCards } from './db/cards.ts';
import { withTransactions } from './db/transactions.ts';
import { withSubscriptions } from './db/subscriptions.ts';
import { withBudgets } from './db/budgets.ts';
import { withGoals } from './db/goals.ts';
import { withCategories } from './db/categories.ts';

export {
  DbHttpError,
  UUID_REGEX,
  assertSafeId,
  createEmptyUserData,
  hashPassword,
  isProductionRuntime,
  throwIfRestError,
  toPublicProfile,
  toUserMetadataPayload,
  verifyPassword,
  type DatabaseProvider,
  type StoredUserRecord,
  type TermsAcceptance,
  type SyncResult,
  type UserFinancialData,
  type UserProfile,
  type UserProfilePatch,
} from './db/shared.ts';

class LumenDatabase extends withCategories(
  withGoals(
    withBudgets(
      withSubscriptions(
        withTransactions(
          withCards(
            withAccounts(
              withData(withUsers(withLocalStore(withSync(withConnection(DbBase)))))
            )
          )
        )
      )
    )
  )
) {}

export const lumenDb = new LumenDatabase();
