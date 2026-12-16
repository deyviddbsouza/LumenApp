import type { DbConstructor } from './base.ts';
import { withCardsCrud } from './cardsCrud.ts';
import { withCardsInvoice } from './cardsInvoice.ts';

/** Repositório de cartões e serviço de pagamento de fatura (composto). */
export function withCards<TBase extends DbConstructor>(Base: TBase) {
  return withCardsInvoice(withCardsCrud(Base));
}
