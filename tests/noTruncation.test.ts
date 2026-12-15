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

  test('chip da TopBar expõe o nome completo', () => {
    const topBar = readFileSync(join(SRC, 'components/TopBar.tsx'), 'utf8');
    expect(topBar).toContain('title={user.name}');
    expect(topBar).toContain('aria-label={`Meu perfil, ${user.name}`}');
    // Título da seção inteiro no celular (sem reticências).
    expect(topBar).toContain('whitespace-nowrap');
  });
});
