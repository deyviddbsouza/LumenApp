import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Regressão: nomes (categoria/conta/cartão/meta/assinatura), títulos de
// lançamento, rótulos e valores NÃO podem cortar com reticências no
// celular ("Assinatur..." no Planejamento, título de transação com
// ~55px úteis em 320px, Receitas/Despesas do dashboard idem).
// Layout reorganizado: nome completo quebra em 2 linhas se preciso,
// valor nunca parte no meio. Única exceção intencional: o chip com o
// primeiro nome na TopBar (sm+, nome completo no title/aria-label e
// no perfil), para não espremer o seletor de mês.

const SRC = new URL('../src', import.meta.url).pathname;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('sem truncamento indevido', () => {
  test('truncate/line-clamp só no chip de nome da TopBar', () => {
    const offenders: string[] = [];
    for (const file of tsxFiles(SRC)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (/\btruncate\b|line-clamp|text-ellipsis/.test(line)) {
          offenders.push(`${file.replace(SRC, 'src')}:${i + 1}`);
        }
      });
    }
    expect(offenders).toHaveLength(1);
    expect(offenders[0]).toContain('TopBar.tsx');
  });

  test('descrição sem conta do lançamento rápido é texto que quebra, não placeholder', () => {
    // Foto do Deyvid: "Crie uma conta para lançamentos rápidos" cortava
    // na borda — era placeholder de input (linha única, sem quebra).
    const bar = readFileSync(join(SRC, 'components/QuickEntryBar.tsx'), 'utf8');
    expect(bar).not.toContain('Crie uma conta para lançamentos rápidos...');
    expect(bar).toContain('Crie uma conta para usar os lançamentos rápidos.');
    expect(bar).toContain('break-words');
    // Placeholder restante curto o bastante para 320px a 16px
    // (pointer coarse): ~148px medidos na Plus Jakarta Sans.
    expect(bar).toContain('placeholder="Ex: Mercado 185,40"');
  });

  test('placeholders longos demais para 320px não voltam', () => {
    // Placeholder de input não quebra: a 16px (iOS/coarse) os textos
    // abaixo passavam da largura útil em 320px e cortavam na borda.
    const banned = [
      'Buscar por nome, categoria ou valor...',
      'Ex: Supermercado, Salário, Conta de luz',
      'Ex: Nubank, Itaú, Inter, Carteira',
      'Ex: Reserva de Emergência, Viagem',
      'Ex: Streaming, Academia, Software',
      'CPF, e-mail, celular ou aleatória',
      'Ex: Itaú, Nubank, Bradesco',
      'Ex: Reserva de R$ 50.000,00',
    ];
    const all = tsxFiles(SRC)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    const formatters = readFileSync(join(SRC, 'utils/formatters.ts'), 'utf8');
    for (const text of banned) {
      expect(all).not.toContain(text);
      expect(formatters).not.toContain(text);
    }
  });

  test('vazios que exibem a busca quebram palavra longa', () => {
    const transactions = readFileSync(
      join(SRC, 'components/views/TransactionsView.tsx'),
      'utf8'
    );
    const picker = readFileSync(
      join(SRC, 'components/CategoryPickerSheet.tsx'),
      'utf8'
    );
    expect(transactions).toContain('break-words text-sm font-semibold');
    expect(picker).toContain('break-words py-6 text-center');
  });

  test('chip da TopBar expõe o nome completo', () => {
    const topBar = readFileSync(join(SRC, 'components/TopBar.tsx'), 'utf8');
    expect(topBar).toContain('title={user.name}');
    expect(topBar).toContain('aria-label={`${SECTION_LABELS.profile}, ${user.name}`}');
    // Título da seção inteiro no celular (sem reticências).
    expect(topBar).toContain('whitespace-nowrap');
  });
});
