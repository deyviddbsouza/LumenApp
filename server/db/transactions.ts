import type { DbConstructor } from './base.ts';
import { withTransactionsCrud } from './transactionsCrud.ts';
import { withTransactionsBulk } from './transactionsBulk.ts';
import { withTransactionsDelete } from './transactionsDelete.ts';

/** Repositório de transações: CRUD, bulk/importação, soft-delete e purge (composto). */
export function withTransactions<TBase extends DbConstructor>(Base: TBase) {
  return withTransactionsDelete(withTransactionsBulk(withTransactionsCrud(Base)));
}
