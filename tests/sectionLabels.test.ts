/**
 * Guarda [estática]: nome de tela tem fonte única
 * (utils/sectionLabels.ts). Sidebar, barra inferior, TopBar,
 * esqueleto de carregamento e atalhos de avatar leem de lá — um
 * rótulo solto num componente é como "Dashboard"/"Meu Perfil"
 * (desktop) divergiram de "Principal"/"Mais" (celular).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SECTION_LABELS } from '../src/utils/sectionLabels';

const SRC = new URL('../src', import.meta.url).pathname;
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

describe('Nomes de tela unificados [estático]', () => {
  test('rótulos vigentes: Principal e Mais nos dois tamanhos', () => {
    expect(SECTION_LABELS).toEqual({
      overview: 'Principal',
      transactions: 'Transações',
      accounts: 'Contas e Cartões',
      budgets: 'Planejamento',
      profile: 'Mais',
    });
  });

  test('navegação, título e esqueleto leem da fonte única', () => {
    for (const rel of [
      'components/Sidebar.tsx',
      'components/TopBar.tsx',
      'components/ViewSkeleton.tsx',
      'components/views/overview/BalanceHero.tsx',
    ]) {
      const source = read(rel);
      expect(source).toContain('SECTION_LABELS');
      // Nenhum nome antigo de tela como literal nesses arquivos.
      expect(source).not.toContain("'Dashboard'");
      expect(source).not.toContain('Meu Perfil');
      expect(source).not.toContain('Meu perfil');
    }
  });

  test('textos que citam o caminho usam o nome vigente da tela', () => {
    const docs = read('components/SobreDocContent.tsx');
    expect(docs).toContain('Mais → Dados → Exportar dados');
    expect(docs).not.toContain('no Perfil');
    expect(docs).not.toContain('do Perfil');
    const publicPage = read('components/PublicDocPage.tsx');
    expect(publicPage).toContain('SECTION_LABELS.profile');
    expect(publicPage).not.toContain('em Perfil');
  });
});
