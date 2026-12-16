export type SectionId =
  | 'overview'
  | 'transactions'
  | 'accounts'
  | 'budgets'
  | 'profile';

export interface ProfileCustomField {
  id: string;
  label: string;
  value: string;
}

export type TransactionType = 'income' | 'expense' | 'transfer';

export type TransactionStatus = 'paid' | 'pending';

export type AccountKind = 'checking' | 'savings' | 'investment' | 'wallet';

export type CardNetwork = 'Mastercard' | 'Visa' | 'Elo' | 'Amex';

export interface Account {
  id: string;
  name: string;
  institution: string;
  kind: AccountKind;
  initialBalanceCents: number;
  yieldLabel?: string;
}

export interface CreditCard {
  id: string;
  name: string;
  issuer: string;
  lastFour: string;
  limitCents: number;
  closingDay: number;
  dueDay: number;
  network: CardNetwork;
}

export interface Transaction {
  id: string;
  title: string;
  amountCents: number;
  type: TransactionType;
  category: string;
  accountId: string;
  targetAccountId?: string;
  cardId?: string;
  date: string; // YYYY-MM-DD
  status: TransactionStatus;
  isRecurring?: boolean;
  installmentCurrent?: number;
  installmentTotal?: number;
  notes?: string;
  /**
   * Identificador externo estável (FITID do extrato), quando importado.
   * Único por usuário entre lançamentos visíveis no servidor: reimportar
   * o mesmo extrato (mesmo em paralelo) não duplica. Lançamentos antigos
   * podem ter o FITID só nas notas ("FITID:...").
   */
  externalId?: string;
  /**
   * Soft delete (só no servidor/armazenamento local): lançamento com
   * deletedAt não aparece em nenhuma lista/saldo e é apagado de vez
   * após a retenção. A API nunca devolve lançamentos excluídos, então
   * no cliente este campo está sempre ausente.
   */
  deletedAt?: string;
}

export interface Subscription {
  id: string;
  name: string;
  category: string;
  amountCents: number;
  billingCycle: 'monthly' | 'yearly';
  nextBillingDate: string; // YYYY-MM-DD
  cardId?: string;
  accountId?: string;
  status: 'active' | 'canceled';
}

export type CategoryKind = 'income' | 'expense';

/** Categoria criada pelo usuário; registros referenciam pelo nome. */
export interface CustomCategory {
  id: string;
  name: string;
  kind: CategoryKind;
  /** Chave de ícone (ver CATEGORY_ICON_KEYS em utils/categories). */
  icon: string;
  createdAt?: string;
}

export interface Budget {
  id: string;
  category: string;
  limitCents: number;
}

export interface Goal {
  id: string;
  title: string;
  targetCents: number;
  currentCents: number;
  monthlyTargetCents: number;
  targetDate: string;
}

export interface CashflowPoint {
  date: string;
  label: string;
  balanceCents: number;
  dayEvents: string[];
}

export interface ParsedQuickEntry {
  title: string;
  amountCents: number;
  type: TransactionType;
  category: string;
  accountId: string;
  cardId?: string;
  installmentTotal?: number;
  isRecurring: boolean;
}
