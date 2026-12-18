import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';

// Estados de acabamento: skeleton (não spinner) em carregamento de
// conteúdo, tela vazia com frase + ação, erro/offline claros e
// excluir com Desfazer onde não há cascata.
const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function tsxFiles(dir: string): string[] {
  return readdirSync(new URL(`../${dir}`, import.meta.url), {
    withFileTypes: true,
  }).flatMap((entry) =>
    entry.isDirectory()
      ? tsxFiles(`${dir}/${entry.name}`)
      : entry.name.endsWith('.tsx')
        ? [`${dir}/${entry.name}`]
        : []
  );
}

describe('estados de acabamento', () => {
  test('spinner só em botão de ação; conteúdo carrega com skeleton', () => {
    const withSpinner = tsxFiles('src').filter((file) =>
      read(file).includes('animate-spin')
    );
    // Único spinner: botão de submit do login/cadastro (ação, não tela).
    expect(withSpinner).toEqual(['src/components/auth/AuthFields.tsx']);
    const app = read('src/App.tsx');
    expect(app).toContain('<ViewSkeleton section={activeSection} />');
    expect(app).toContain('fallback={<ViewSkeleton');
  });

  test('listas vazias têm frase e ação', () => {
    const accounts = read('src/components/views/AccountsAndCardsView.tsx');
    for (const phrase of [
      'Nenhuma conta cadastrada',
      'Criar primeira conta',
      'Nenhum cartão de crédito cadastrado',
      'Adicionar cartão',
      'Nenhuma assinatura cadastrada',
      'Adicionar assinatura',
    ]) {
      expect(accounts).toContain(phrase);
    }
    const planning = read('src/components/views/BudgetsAndGoalsView.tsx');
    for (const phrase of [
      'Nenhum teto de gastos definido',
      'Criar primeiro orçamento',
      'Nenhuma meta financeira criada',
      'Criar primeira meta',
    ]) {
      expect(planning).toContain(phrase);
    }
    const tx = read('src/components/views/TransactionsView.tsx');
    expect(tx).toContain('Nenhuma transação para');
    expect(tx).toContain('Limpar filtros');
    expect(tx).toContain('Nova transação');
  });

  test('erro de rede vira mensagem clara e sync falho mostra banner', () => {
    const api = read('src/data/apiClient.ts');
    expect(api).toContain(
      'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
    );
    expect(api).not.toContain('Erro na requisição (');
    const banner = read('src/components/SyncErrorBanner.tsx');
    expect(banner).toContain('Tentar de novo');
    expect(banner).toContain('Mostrando a última versão carregada');
    expect(read('src/App.tsx')).toContain('<SyncErrorBanner');
    expect(read('src/components/OfflineIndicator.tsx')).toContain(
      'Sem conexão'
    );
  });

  test('excluir sem cascata tem Desfazer; com cascata pede confirmação', () => {
    const data = read('src/hooks/useData.ts');
    // Helper genérico em optimistic.ts, usado pelas 3 entidades.
    expect(data).toContain('deleteFromListWithUndo');
    expect(read('src/hooks/optimistic.ts')).toContain('makeDeleteItemWithUndo');
    for (const message of [
      'Assinatura excluída',
      'Planejamento excluído',
      'Meta excluída',
    ]) {
      expect(data).toContain(message);
    }
    // Conta/cartão/categoria apagam/movem registros: confirmação fica.
    for (const title of [
      'Excluir conta?',
      'Excluir cartão?',
      'Excluir categoria?',
    ]) {
      expect(data).toContain(title);
    }
  });
});
