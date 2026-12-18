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
  /**
   * Soft delete (só servidor/armazenamento local): conta excluída
   * some das listas e os lançamentos vinculados vão junto
   * (soft-deleted com o mesmo instante); Desfazer restaura tudo com
   * os mesmos ids. Purge definitivo após a retenção (30 dias). A
   * API nunca devolve contas excluídas.
   */
  deletedAt?: string;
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
  /** Soft delete, idem Account.deletedAt. */
  deletedAt?: string;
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
  /**
   * Liga as linhas de uma mesma compra parcelada (uma linha por
   * parcela, criadas ao salvar). Ausente em lançamento avulso e em
   * registros antigos com installmentTotal sem grupo — esses não são
   * migrados em silêncio e seguem valendo como linha única.
   */
  installmentGroupId?: string;
  /**
   * Ocorrência gerada automaticamente: id da assinatura ou do
   * lançamento recorrente raiz que a gerou, e a data da ocorrência.
   * O par (fonte, ocorrência) é a chave de idempotência da geração
   * (único no servidor, inclusive sobre soft-deleted): abrir em dois
   * aparelhos não duplica e excluir o gerado não o regenera.
   * Ausente em lançamento manual/importado e na raiz recorrente.
   */
  recurrenceSourceId?: string;
  recurrenceOccurrenceDate?: string;
  /**
   * Liga as partes de um lançamento dividido em categorias (uma linha
   * por parte, mesma data/conta/cartão, soma = total). Cada parte é
   * um lançamento de verdade: saldo, fatura, orçamento e totais somam
   * as partes uma única vez, sem regra especial. Editar/excluir pelo
   * modal/lista trata o grupo inteiro. Ausente em lançamento comum.
   */
  splitGroupId?: string;
  /**
   * Reconciliação: instante em que o lançamento foi conferido com o
   * extrato do banco. Ausente = não conferido. Importados do extrato
   * nascem conferidos; o toggle na lista marca/desmarca.
   */
  reconciledAt?: string;
  /**
   * Lançamento de "Ajuste de saldo": corrige o saldo da conta para o
   * valor do banco sem reescrever o saldo inicial nem o histórico.
   * Conta no saldo, mas fica fora de receitas/despesas do mês,
   * orçamento e categorias (não é gasto nem ganho).
   */
  isBalanceAdjustment?: boolean;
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
  /**
   * Dia âncora da cobrança (1–31): cobrança dia 31 gera 28/29 em
   * fevereiro e volta a 31 em março. Sem ele, a âncora é o dia da
   * nextBillingDate atual (registros antigos).
   */
  billingDay?: number;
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
  /**
   * Mês de vigência (YYYY-MM): vale deste mês em diante até uma
   * vigência mais nova da mesma categoria. Editar o limite no mês
   * exibido cria/atualiza a linha DAQUELE mês — meses passados
   * continuam avaliados pelo limite que valia neles. Ausente =
   * registro anterior à vigência (vale desde sempre, até a
   * migração 014 preencher com o mês de criação).
   */
  month?: string;
  /** Sobra do mês anterior soma ao limite deste mês (opcional). */
  rollover?: boolean;
  /**
   * 'total' = teto geral do mês, independente das categorias
   * (category guarda o sentinela TOTAL_BUDGET_CATEGORY). Ausente =
   * orçamento de categoria.
   */
  kind?: 'category' | 'total';
}

export interface Goal {
  id: string;
  title: string;
  targetCents: number;
  /** Aportes só-registro acumulados (sem movimentar conta). */
  currentCents: number;
  monthlyTargetCents: number;
  targetDate: string;
  /**
   * Conta vinculada (opcional): o progresso soma, além dos aportes
   * só-registro, a variação do saldo da conta desde o vínculo
   * (linkedBaselineCents). Aporte debitando outra conta vira
   * transferência para a vinculada e NÃO soma em currentCents —
   * senão contaria duas vezes. Rendimento que entra no saldo
   * alimenta a meta automaticamente.
   */
  linkedAccountId?: string;
  linkedBaselineCents?: number;
}

/** Aporte registrado numa meta (histórico para ritmo real). */
export interface GoalContributionRecord {
  id: string;
  goalId: string;
  /** Delta aplicado (positivo; reversão marca reversedAt). */
  amountCents: number;
  date: string; // YYYY-MM-DD
  /** Conta debitada, quando o aporte movimentou dinheiro. */
  accountId?: string;
  /** Lançamento criado pelo aporte (despesa ou transferência). */
  transactionId?: string;
  /** true = só registro, sem movimentar conta. */
  recordOnly: boolean;
  reversedAt?: string;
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
  targetAccountId?: string;
  cardId?: string;
  /** Data interpretada (YYYY-MM-DD); sem data no texto, é hoje. */
  date: string;
  /** Rótulo honesto da data pra prévia, ex.: "ontem · 15/12/2026". */
  dateLabel: string;
  status: TransactionStatus;
  installmentTotal?: number;
  /**
   * Semântica do valor quando parcelado: 'total' ("3600 em 12x" — o
   * valor é o total da compra) ou 'installment' ("3x de 500" — o
   * valor é o de cada parcela). Sem parcelamento, ausente.
   */
  installmentAmountMode?: 'total' | 'installment';
  isRecurring: boolean;
  /**
   * Algo no texto não pôde ser interpretado com segurança (data inválida,
   * transferência sem destino, parcelas acima do limite). A prévia mostra
   * o aviso e bloqueia o lançamento em vez de salvar pela metade.
   */
  warning?: string;
}
