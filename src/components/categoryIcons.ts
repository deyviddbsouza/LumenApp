import type React from 'react';
import {
  ArrowLeftRight,
  Briefcase,
  BriefcaseBusiness,
  Car,
  CircleArrowDown,
  CreditCard,
  Dumbbell,
  Gamepad2,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
  PawPrint,
  Plane,
  Repeat,
  Shapes,
  ShoppingBag,
  Store,
  Tag,
  TrendingUp,
  Undo2,
  UtensilsCrossed,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { CustomCategory } from '../types/lumen';
import type { CategoryIconKey } from '../utils/categories';
import { getCategoryColor } from '../utils/formatters';

/** Ícones que o usuário pode escolher para uma categoria personalizada. */
export const CATEGORY_ICON_BY_KEY: Record<CategoryIconKey, LucideIcon> = {
  tag: Tag,
  utensils: UtensilsCrossed,
  home: Home,
  car: Car,
  'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap,
  gamepad: Gamepad2,
  repeat: Repeat,
  'shopping-bag': ShoppingBag,
  laptop: Laptop,
  wrench: Wrench,
  briefcase: Briefcase,
  'trending-up': TrendingUp,
  'paw-print': PawPrint,
  dumbbell: Dumbbell,
  plane: Plane,
};

/** Ícone por categoria padrão, compartilhado entre as telas. */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Alimentação: UtensilsCrossed,
  Moradia: Home,
  Transporte: Car,
  Saúde: HeartPulse,
  Educação: GraduationCap,
  Lazer: Gamepad2,
  Assinaturas: Repeat,
  Compras: ShoppingBag,
  Equipamentos: Laptop,
  Serviços: Wrench,
  'Cartão de Crédito': CreditCard,
  Outros: Shapes,
  Salário: BriefcaseBusiness,
  Freelance: Briefcase,
  Investimentos: TrendingUp,
  Vendas: Store,
  Reembolso: Undo2,
  Receitas: CircleArrowDown,
  Transferência: ArrowLeftRight,
};

/**
 * Ícone de uma categoria pelo nome: padrão primeiro, depois o ícone
 * escolhido na categoria personalizada do usuário, senão etiqueta.
 */
export const categoryIcon = (
  category: string,
  customCategories?: CustomCategory[]
): LucideIcon => {
  const standard = CATEGORY_ICONS[category];
  if (standard) return standard;
  const custom = customCategories?.find(
    (c) => c.name.toLocaleLowerCase('pt-BR') === category.toLocaleLowerCase('pt-BR')
  );
  if (custom) {
    return (
      CATEGORY_ICON_BY_KEY[custom.icon as CategoryIconKey] ?? Tag
    );
  }
  return Tag;
};

/**
 * Cor da categoria (fonte única: getCategoryColor) para o círculo do
 * ícone — mesma cor da fatia no gráfico, na lista, no planejamento e
 * nos seletores. Vai como variável CSS: a classe .lumen-cat-icon
 * (index.css) dilui o fundo e clareia a cor no tema escuro.
 */
export const categoryColorStyle = (
  category: string
): React.CSSProperties =>
  ({
    '--lumen-cat': getCategoryColor(category),
  }) as React.CSSProperties;
