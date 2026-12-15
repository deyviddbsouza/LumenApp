/**
 * Dados de exemplo compartilhados pelos testes de interface.
 * Datas fixas em dezembro/2026 (mês selecionado) + novembro para o
 * filtro "Todos" — determinístico, sem depender do relógio.
 */
import {
  createEmptyState,
  type LumenState,
} from '../../src/data/lumenRepository';
import type { Transaction } from '../../src/types/lumen';

export const SELECTED_MONTH = '2026-12';

export function makeTx(
  overrides: Partial<Transaction> & Pick<Transaction, 'id' | 'title'>
): Transaction {
  return {
    amountCents: 10000,
    type: 'expense',
    category: 'Alimentação',
    accountId: 'acc-1',
    date: '2026-12-10',
    status: 'paid',
    ...overrides,
  };
}

export function makeState(overrides: Partial<LumenState> = {}): LumenState {
  return {
    ...createEmptyState(),
    accounts: [
      {
        id: 'acc-1',
        name: 'Conta corrente',
        institution: 'Nubank',
        kind: 'checking',
        initialBalanceCents: 0,
      },
    ],
    transactions: [
      makeTx({ id: 'tx-cafe', title: 'Café da manhã', amountCents: 2500 }),
      makeTx({
        id: 'tx-salario',
        title: 'Salário',
        type: 'income',
        category: 'Salário',
        amountCents: 500000,
        date: '2026-12-05',
      }),
      makeTx({
        id: 'tx-aluguel',
        title: 'Aluguel',
        category: 'Moradia',
        amountCents: 150000,
        date: '2026-12-08',
        status: 'pending',
      }),
      makeTx({
        id: 'tx-novembro',
        title: 'Mercado de novembro',
        amountCents: 40000,
        date: '2026-11-20',
      }),
    ],
    ...overrides,
  };
}
