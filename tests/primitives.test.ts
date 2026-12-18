import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Primitivos de componente: Button/IconButton/Chip são a única fonte das
// classes de botão. Fora deles, nada do padrão antigo solto e nenhum
// controle com alvo mínimo abaixo de 44px.
const SRC = new URL('../src', import.meta.url).pathname;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith('.tsx') ? [path] : [];
  });
}

const files = tsxFiles(SRC).filter((f) => !f.includes('/components/ui/'));
const read = (f: string) => readFileSync(f, 'utf8');

describe('primitivos de botão', () => {
  test('padrão primário solto só existe no primitivo', () => {
    for (const file of files) {
      const content = read(file);
      expect(content, file).not.toContain('bg-accent hover:bg-accent-hover');
      expect(content, file).not.toContain('bg-danger-strong hover:bg-danger');
    }
  });

  test('nenhum controle com altura/largura mínima abaixo de 44px', () => {
    for (const file of files) {
      const content = read(file);
      const small = content.match(
        /(?:sm:)?(?:min-h-\[(?:[0-3]\d|4[0-3])px\]|min-w-\[(?:3[6-9]|4[0-3])px\]|min-h-(?:[1-9]|10)\b|min-w-10\b)/g
      );
      expect(small ?? [], file).toEqual([]);
    }
  });

  test('primitivos nascem com alvo ≥44px e raio consistente', () => {
    const primitive = read(join(SRC, 'components/ui/Button.tsx'));
    expect(primitive).toContain("sm: 'min-h-[44px]");
    expect(primitive).toContain('min-h-[44px] min-w-[44px]');
    expect(primitive).toContain('min-h-[44px] shrink-0');
    expect(primitive).toContain("shape === 'pill' ? 'rounded-full'");
  });

  test('seletor de mês usa IconButton (44px), não botão de 36px', () => {
    for (const rel of [
      'components/views/overview/BalanceHero.tsx',
      'components/TopBar.tsx',
      'App.tsx',
    ]) {
      const content = read(join(SRC, rel));
      const idx = content.indexOf('aria-label="Mês anterior"');
      expect(idx, rel).toBeGreaterThan(-1);
      expect(content.slice(Math.max(0, idx - 300), idx), rel).toContain(
        '<IconButton'
      );
    }
  });

  test('migração ampla: Button/IconButton/Chip usados no app inteiro', () => {
    const all = files.map(read).join('\n');
    expect(all.match(/<Button[\s>]/g)?.length ?? 0).toBeGreaterThanOrEqual(60);
    expect(all.match(/<IconButton[\s>]/g)?.length ?? 0).toBeGreaterThanOrEqual(25);
    expect(all.match(/<Chip[\s>]/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
  });
});
