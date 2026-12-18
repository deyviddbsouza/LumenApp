// Catálogo de categorias padrão: nomes, cores e sugestão por palavra-chave.
// Separado de formatters.ts (fachada) sem mudança de comportamento.
import { escapeRegExp } from './textNormalize.ts';

export const EXPENSE_CATEGORIES = [
  'Alimentação',
  'Moradia',
  'Transporte',
  'Saúde',
  'Educação',
  'Lazer',
  'Assinaturas',
  'Compras',
  'Equipamentos',
  'Serviços',
  'Cartão de Crédito',
  'Outros',
];

export const INCOME_CATEGORIES = [
  'Salário',
  'Freelance',
  'Investimentos',
  'Vendas',
  'Reembolso',
  'Receitas',
];

export const ALL_CATEGORIES = Array.from(
  new Set([...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES, 'Transferência'])
);

export const CATEGORY_COLORS: Record<string, string> = {
  Alimentação: '#059669',
  Moradia: '#0F172A',
  Transporte: '#0284C7',
  Saúde: '#E11D48',
  Educação: '#7C3AED',
  Lazer: '#C2410C', /* orange-700: ícone ≥3:1 (amber-600 dava 2,86:1) */
  Assinaturas: '#6366F1',
  Compras: '#B45309',
  Equipamentos: '#475569',
  Serviços: '#0D9488',
  'Cartão de Crédito': '#334155',
  Salário: '#15803D', /* green-700: ícone ≥3:1 (green-600 dava 2,95:1) */
  Freelance: '#0284C7',
  Investimentos: '#B45309',
  Outros: '#78716C',
  Vendas: '#15803D',
  Reembolso: '#0F766E',
  Receitas: '#15803D',
  Transferência: '#7C3AED',
};

/**
 * Paleta para categorias personalizadas/desconhecidas: cor determinística
 * pelo nome (mesma categoria, mesma cor em todo o app e entre sessões),
 * em vez de todas caírem no mesmo cinza. Tons escuros o bastante para
 * ícone/fatia com contraste >= 3:1 sobre fundo claro.
 */
const CUSTOM_CATEGORY_PALETTE = [
  '#B45309', '#BE123C', '#7C3AED', '#1D4ED8', '#0F766E',
  '#15803D', '#A21CAF', '#C2410C', '#0369A1', '#4D7C0F',
];

export function getCategoryColor(category: string): string {
  const known = CATEGORY_COLORS[category];
  if (known) return known;
  let hash = 0;
  for (const ch of category.trim().toLocaleLowerCase('pt-BR')) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  }
  return CUSTOM_CATEGORY_PALETTE[hash % CUSTOM_CATEGORY_PALETTE.length] ?? '#64748B';
}

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  { category: 'Alimentação', keywords: ['almoço', 'almoco', 'jantar', 'ifood', 'restaurante', 'padaria', 'café', 'cafe', 'mercado', 'supermercado', 'lanche', 'pizza'] },
  { category: 'Transporte', keywords: ['uber', '99', 'combustível', 'combustivel', 'gasolina', 'estacionamento', 'metrô', 'metro', 'passagem', 'pedágio', 'corrida'] },
  { category: 'Assinaturas', keywords: ['netflix', 'spotify', 'icloud', 'youtube', 'prime video', 'chatgpt', 'claude', 'adobe', 'assinatura'] },
  { category: 'Moradia', keywords: ['aluguel', 'condomínio', 'condominio', 'luz', 'energia', 'água', 'agua', 'internet', 'fibra', 'gás'] },
  { category: 'Saúde', keywords: ['farmácia', 'farmacia', 'academia', 'consulta', 'médico', 'exame', 'plano de saúde'] },
  { category: 'Equipamentos', keywords: ['notebook', 'iphone', 'macbook', 'monitor', 'teclado', 'setup', 'eletrônico'] },
  { category: 'Educação', keywords: ['curso', 'livro', 'faculdade', 'mentoria', 'inglês'] },
  { category: 'Salário', keywords: ['salário', 'salario', 'holerite', 'pró-labore'] },
  { category: 'Freelance', keywords: ['freelance', 'freela', 'consultoria'] },
  { category: 'Investimentos', keywords: ['dividendo', 'rendimento', 'cdb', 'tesouro', 'aporte'] },
  { category: 'Reembolso', keywords: ['reembolso', 'estorno'] },
  { category: 'Vendas', keywords: ['vendi', 'venda'] },
];


export function suggestCategory(
  title: string,
  type: 'income' | 'expense'
): string {
  const lower = title.toLowerCase();
  const allowed =
    type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  for (const entry of CATEGORY_KEYWORDS) {
    if (!allowed.includes(entry.category)) continue;
    const hit = entry.keywords.some((kw) =>
      new RegExp(`(?<![a-zà-ÿ0-9])${escapeRegExp(kw)}s?(?![a-zà-ÿ0-9])`).test(
        lower
      )
    );
    if (hit) return entry.category;
  }
  return type === 'income' ? 'Receitas' : 'Outros';
}

