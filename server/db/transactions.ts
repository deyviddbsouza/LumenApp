import type { DbConstructor } from './base.ts';
import { withTransactionsCrud } from './transactionsCrud.ts';
import { withTransactionsBulk } from './transactionsBulk.ts';
import { withTransactionsDelete } from './transactionsDelete.ts';
import { withTransactionsInstallments } from './transactionsInstallments.ts';

/** Repositório de transações: CRUD, bulk/importação, soft-delete e grupo de parcelas (composto). */
export function withTransactions<TBase extends DbConstructor>(Base: TBase) {
  return withTransactionsInstallments(
    withTransactionsDelete(withTransactionsBulk(withTransactionsCrud(Base)))
  );
}
