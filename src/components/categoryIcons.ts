import {
  ArrowLeftRight,
  Briefcase,
  BriefcaseBusiness,
  Car,
  CircleArrowDown,
  CreditCard,
  Gamepad2,
  GraduationCap,
  HeartPulse,
  Home,
  Laptop,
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

/** Ícone por categoria, compartilhado entre Transações e Planejamento. */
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

export const categoryIcon = (category: string): LucideIcon =>
  CATEGORY_ICONS[category] ?? Tag;
