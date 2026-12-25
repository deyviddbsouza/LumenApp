import type { SectionId } from '../types/lumen';

/**
 * Fonte única dos nomes das telas.
 *
 * Sidebar (desktop), barra inferior (celular/tablet), título da
 * TopBar, esqueletos de carregamento e aria-labels leem daqui, para
 * a mesma tela nunca ter dois nomes conforme o tamanho da janela
 * (antes: "Dashboard"/"Meu Perfil" no desktop contra
 * "Principal"/"Mais" no celular).
 *
 * "Mais" descreve a tela melhor que "Meu Perfil": além do perfil,
 * ela guarda contas e cartões, tema, lembretes, categorias, dados
 * e o controle da conta. Os textos de ajuda/termos que citam o
 * caminho ("Mais → Dados → Exportar dados") já usavam esse nome.
 */
export const SECTION_LABELS: Record<SectionId, string> = {
  overview: 'Principal',
  transactions: 'Transações',
  accounts: 'Contas e Cartões',
  budgets: 'Planejamento',
  profile: 'Mais',
};
