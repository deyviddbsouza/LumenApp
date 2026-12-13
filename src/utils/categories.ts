import type {
  Budget,
  CategoryKind,
  CustomCategory,
  Subscription,
  Transaction,
} from '../types/lumen.ts';
import {
  ALL_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from './formatters.ts';

/**
 * Categorias personalizadas.
 *
 * Lançamentos, orçamentos e assinaturas guardam a categoria pelo NOME
 * (string), como sempre foi. Por isso:
 * - o nome precisa ser único por usuário (sem diferenciar maiúsculas),
 *   inclusive contra as categorias padrão — dois tipos com o mesmo nome
 *   tornariam ícone/filtro ambíguos;
 * - renomear atualiza todos os registros que usam o nome antigo;
 * - excluir move lançamentos/assinaturas para a categoria padrão de
 *   reserva ('Outros'/'Receitas') e remove o orçamento da categoria
 *   (fundir limites seria inventar um valor que o usuário não definiu).
 */

export const CATEGORY_ICON_KEYS = [
  'tag',
  'utensils',
  'home',
  'car',
  'heart-pulse',
  'graduation-cap',
  'gamepad',
  'repeat',
  'shopping-bag',
  'laptop',
  'wrench',
  'briefcase',
  'trending-up',
  'paw-print',
  'dumbbell',
  'plane',
] as const;

export type CategoryIconKey = (typeof CATEGORY_ICON_KEYS)[number];

export const CATEGORY_ICON_LABELS: Record<CategoryIconKey, string> = {
  tag: 'Etiqueta',
  utensils: 'Alimentação',
  home: 'Casa',
  car: 'Carro',
  'heart-pulse': 'Saúde',
  'graduation-cap': 'Estudos',
  gamepad: 'Jogos',
  repeat: 'Recorrente',
  'shopping-bag': 'Compras',
  laptop: 'Tecnologia',
  wrench: 'Serviços',
  briefcase: 'Trabalho',
  'trending-up': 'Investimentos',
  'paw-print': 'Pet',
  dumbbell: 'Academia',
  plane: 'Viagem',
};

export const MAX_CUSTOM_CATEGORIES = 100;
export const CATEGORY_NAME_MIN = 2;
export const CATEGORY_NAME_MAX = 40;

/** Categoria padrão de reserva ao excluir uma personalizada. */
export const FALLBACK_CATEGORY: Record<CategoryKind, string> = {
  expense: 'Outros',
  income: 'Receitas',
};

export function normalizeCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

function nameKey(name: string): string {
  return normalizeCategoryName(name).toLocaleLowerCase('pt-BR');
}

export interface CategoryInput {
  name: string;
  kind: CategoryKind;
  icon: string;
}

/**
 * Valida a entrada de uma categoria personalizada contra as padrão e as
 * já existentes do usuário. Retorna a entrada normalizada ou a mensagem
 * de erro (pt-BR, pronta para exibir).
 */
export function validateCategoryInput(
  input: { name?: unknown; kind?: unknown; icon?: unknown },
  existing: CustomCategory[],
  excludeId?: string
): CategoryInput | string {
  if (typeof input.name !== 'string' || !normalizeCategoryName(input.name)) {
    return 'Informe o nome da categoria.';
  }
  const name = normalizeCategoryName(input.name);
  if (name.length < CATEGORY_NAME_MIN || name.length > CATEGORY_NAME_MAX) {
    return `O nome da categoria precisa ter entre ${CATEGORY_NAME_MIN} e ${CATEGORY_NAME_MAX} caracteres.`;
  }
  // Caracteres de controle e curingas de LIKE quebrariam buscas/filtros.
  if (/[\u0000-\u001f\u007f%_\\]/.test(name)) {
    return 'O nome da categoria contém caracteres não permitidos.';
  }
  if (input.kind !== 'income' && input.kind !== 'expense') {
    return 'Tipo de categoria inválido.';
  }
  const icon =
    input.icon === undefined || input.icon === null || input.icon === ''
      ? 'tag'
      : input.icon;
  if (
    typeof icon !== 'string' ||
    !(CATEGORY_ICON_KEYS as readonly string[]).includes(icon)
  ) {
    return 'Ícone de categoria inválido.';
  }

  const key = nameKey(name);
  if (ALL_CATEGORIES.some((c) => nameKey(c) === key)) {
    return `“${name}” já é uma categoria padrão do app.`;
  }
  const duplicate = existing.some(
    (c) => c.id !== excludeId && nameKey(c.name) === key
  );
  if (duplicate) {
    return `Você já tem uma categoria chamada “${name}”.`;
  }
  if (!excludeId && existing.length >= MAX_CUSTOM_CATEGORIES) {
    return `Limite de ${MAX_CUSTOM_CATEGORIES} categorias personalizadas atingido.`;
  }

  return { name, kind: input.kind, icon };
}

/** Nomes selecionáveis para um tipo: padrão + personalizadas daquele tipo. */
export function categoryNamesForKind(
  custom: CustomCategory[] | undefined,
  kind: CategoryKind
): string[] {
  const defaults = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const seen = new Set(defaults.map(nameKey));
  const names = [...defaults];
  for (const cat of custom ?? []) {
    if (cat.kind !== kind) continue;
    const key = nameKey(cat.name);
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(cat.name);
  }
  return names;
}

/** Todos os nomes (padrão + personalizadas + Transferência), sem duplicar. */
export function allCategoryNames(
  custom: CustomCategory[] | undefined
): string[] {
  const seen = new Set(ALL_CATEGORIES.map(nameKey));
  const names = [...ALL_CATEGORIES];
  for (const cat of custom ?? []) {
    const key = nameKey(cat.name);
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(cat.name);
  }
  return names;
}

export interface CategoryUsage {
  transactions: number;
  subscriptions: number;
  budgets: number;
}

export function countCategoryUsage(
  name: string,
  data: {
    transactions: Transaction[];
    subscriptions: Subscription[];
    budgets: Budget[];
  }
): CategoryUsage {
  const key = nameKey(name);
  return {
    transactions: data.transactions.filter(
      (t) => t.type !== 'transfer' && nameKey(t.category) === key
    ).length,
    subscriptions: data.subscriptions.filter(
      (s) => nameKey(s.category) === key
    ).length,
    budgets: data.budgets.filter((b) => nameKey(b.category) === key).length,
  };
}

/** Renomeia a categoria em lançamentos, assinaturas e orçamentos. */
export function renameCategoryInRecords<
  T extends {
    transactions: Transaction[];
    subscriptions: Subscription[];
    budgets: Budget[];
  },
>(data: T, oldName: string, newName: string): T {
  const key = nameKey(oldName);
  return {
    ...data,
    transactions: data.transactions.map((t) =>
      t.type !== 'transfer' && nameKey(t.category) === key
        ? { ...t, category: newName }
        : t
    ),
    subscriptions: data.subscriptions.map((s) =>
      nameKey(s.category) === key ? { ...s, category: newName } : s
    ),
    budgets: data.budgets.map((b) =>
      nameKey(b.category) === key ? { ...b, category: newName } : b
    ),
  };
}

/**
 * Exclusão: lançamentos vão para a reserva do tipo deles ('Outros' para
 * despesa, 'Receitas' para receita), assinaturas para 'Outros' e o
 * orçamento da categoria é removido. Transferências não são tocadas.
 */
export function moveCategoryRecordsToFallback<
  T extends {
    transactions: Transaction[];
    subscriptions: Subscription[];
    budgets: Budget[];
  },
>(data: T, name: string): T {
  const key = nameKey(name);
  return {
    ...data,
    transactions: data.transactions.map((t) =>
      t.type !== 'transfer' && nameKey(t.category) === key
        ? { ...t, category: FALLBACK_CATEGORY[t.type] }
        : t
    ),
    subscriptions: data.subscriptions.map((s) =>
      nameKey(s.category) === key
        ? { ...s, category: FALLBACK_CATEGORY.expense }
        : s
    ),
    budgets: data.budgets.filter((b) => nameKey(b.category) !== key),
  };
}
