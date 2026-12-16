import { describe, expect, test } from 'bun:test';
import {
  allCategoryNames,
  categoryNamesForKind,
  countCategoryUsage,
  moveCategoryRecordsToFallback,
  validateCategoryInput,
} from '../src/utils/categories';
import { renameCategoryInRecords } from '../src/utils/categories';
import type {
  Budget,
  CustomCategory,
  Subscription,
  Transaction,
} from '../src/types/lumen';

// noUncheckedIndexedAccess: acesso indexado pode ser undefined; must()
// falha com mensagem clara em vez de deixar o teste quebrar adiante.
function must<T>(value: T | undefined, label = 'elemento esperado'): T {
  if (value === undefined) {
    throw new Error(`Esperado ${label}, mas veio undefined`);
  }
  return value;
}

const pet: CustomCategory = {
  id: 'cat_1',
  name: 'Pet',
  kind: 'expense',
  icon: 'paw-print',
};
const freela: CustomCategory = {
  id: 'cat_2',
  name: 'Freela',
  kind: 'income',
  icon: 'briefcase',
};

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: partial.id ?? 'tx-1',
    title: partial.title ?? 'Lançamento',
    amountCents: partial.amountCents ?? 10_000,
    type: partial.type ?? 'expense',
    category: partial.category ?? 'Outros',
    accountId: partial.accountId ?? 'acc-1',
    date: partial.date ?? '2026-12-13',
    status: partial.status ?? 'paid',
    ...partial,
  };
}

describe('validateCategoryInput', () => {
  test('aceita e normaliza nome, tipo e ícone', () => {
    expect(
      validateCategoryInput(
        { name: '  Academia   do bairro ', kind: 'expense', icon: 'dumbbell' },
        []
      )
    ).toEqual({
      name: 'Academia do bairro',
      kind: 'expense',
      icon: 'dumbbell',
    });
    expect(
      validateCategoryInput({ name: 'Pet', kind: 'expense' }, [])
    ).toEqual({ name: 'Pet', kind: 'expense', icon: 'tag' });
  });

  test('rejeita nome vazio, curto, longo ou com curingas', () => {
    expect(validateCategoryInput({ name: ' ', kind: 'expense' }, [])).toBeString();
    expect(validateCategoryInput({ name: 'A', kind: 'expense' }, [])).toBeString();
    expect(
      validateCategoryInput({ name: 'x'.repeat(41), kind: 'expense' }, [])
    ).toBeString();
    expect(
      validateCategoryInput({ name: 'Pet%', kind: 'expense' }, [])
    ).toBeString();
    expect(
      validateCategoryInput({ name: 'Pet_1', kind: 'expense' }, [])
    ).toBeString();
  });

  test('rejeita tipo e ícone inválidos', () => {
    expect(validateCategoryInput({ name: 'Pet', kind: 'transfer' }, [])).toBeString();
    expect(
      validateCategoryInput({ name: 'Pet', kind: 'expense', icon: 'rocket' }, [])
    ).toBeString();
  });

  test('rejeita colisão com categoria padrão, ignorando maiúsculas', () => {
    expect(
      validateCategoryInput({ name: 'alimentação', kind: 'expense' }, [])
    ).toContain('padrão');
    expect(
      validateCategoryInput({ name: 'Salário', kind: 'expense' }, [])
    ).toContain('padrão');
    expect(
      validateCategoryInput({ name: 'Transferência', kind: 'income' }, [])
    ).toContain('padrão');
  });

  test('rejeita duplicada do usuário em qualquer tipo, mas permite editar a própria', () => {
    expect(
      validateCategoryInput({ name: 'PET', kind: 'income' }, [pet])
    ).toContain('já tem');
    expect(
      validateCategoryInput(
        { name: 'Pet', kind: 'expense', icon: 'tag' },
        [pet],
        pet.id
      )
    ).toEqual({ name: 'Pet', kind: 'expense', icon: 'tag' });
  });
});

describe('categoryNamesForKind / allCategoryNames', () => {
  test('personalizadas entram só no tipo delas, sem duplicar', () => {
    const expense = categoryNamesForKind([pet, freela], 'expense');
    const income = categoryNamesForKind([pet, freela], 'income');
    expect(expense).toContain('Pet');
    expect(expense).not.toContain('Freela');
    expect(income).toContain('Freela');
    expect(income).not.toContain('Pet');
    expect(expense).toContain('Alimentação');

    const all = allCategoryNames([pet, freela]);
    expect(all).toContain('Pet');
    expect(all).toContain('Freela');
    expect(all).toContain('Transferência');
    expect(new Set(all).size).toBe(all.length);
  });
});

const budgets: Budget[] = [
  { id: 'bud-1', category: 'Pet', limitCents: 30_000 },
  { id: 'bud-2', category: 'Alimentação', limitCents: 90_000 },
];
const subscriptions: Subscription[] = [
  {
    id: 'sub-1',
    name: 'Plano pet',
    category: 'pet',
    amountCents: 9_990,
    billingCycle: 'monthly',
    nextBillingDate: '2026-12-20',
    status: 'active',
  },
];
const transactions: Transaction[] = [
  tx({ id: 'a', category: 'Pet', type: 'expense' }),
  tx({ id: 'b', category: 'PET', type: 'income' }),
  tx({ id: 'c', category: 'Pet', type: 'transfer' }),
  tx({ id: 'd', category: 'Alimentação', type: 'expense' }),
];

describe('countCategoryUsage', () => {
  test('conta lançamentos (sem transferência), assinaturas e orçamentos', () => {
    expect(
      countCategoryUsage('Pet', { transactions, subscriptions, budgets })
    ).toEqual({ transactions: 2, subscriptions: 1, budgets: 1 });
  });
});

describe('renameCategoryInRecords', () => {
  test('renomeia em tudo, ignorando maiúsculas e sem tocar transferência', () => {
    const renamed = renameCategoryInRecords(
      { transactions, subscriptions, budgets },
      'Pet',
      'Animais'
    );
    expect(renamed.transactions.map((t) => t.category)).toEqual([
      'Animais',
      'Animais',
      'Pet',
      'Alimentação',
    ]);
    expect(must(renamed.subscriptions[0]).category).toBe('Animais');
    expect(must(renamed.budgets[0]).category).toBe('Animais');
    expect(must(renamed.budgets[1]).category).toBe('Alimentação');
  });
});

describe('moveCategoryRecordsToFallback', () => {
  test('excluir move para Outros/Receitas e remove o orçamento dela', () => {
    const moved = moveCategoryRecordsToFallback(
      { transactions, subscriptions, budgets },
      'Pet'
    );
    expect(moved.transactions.map((t) => t.category)).toEqual([
      'Outros',
      'Receitas',
      'Pet',
      'Alimentação',
    ]);
    expect(must(moved.subscriptions[0]).category).toBe('Outros');
    expect(moved.budgets.map((b) => b.id)).toEqual(['bud-2']);
  });
});
