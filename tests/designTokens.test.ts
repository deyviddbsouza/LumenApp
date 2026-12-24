import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Tokens de design: a identidade vive no @theme do src/index.css.
 * Componente novo não deve espalhar hex arbitrário nem cor nomeada do
 * Tailwind — usa o token semântico (surface/card/ink/accent/...).
 * Paletas de dados (cor de categoria/avatar em formatters/ProfileView)
 * são valores gravados, não classe, e ficam fora desta guarda.
 */
const root = new URL('../src/', import.meta.url).pathname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx|ts)$/.test(name) ? [path] : [];
  });
}

describe('tokens de design', () => {
  const css = readFileSync(join(root, 'index.css'), 'utf8');

  test('@theme define os tokens da identidade com os valores atuais', () => {
    expect(css).toContain('@theme {');
    expect(css).toContain('--color-surface: #F7F7F4;');
    expect(css).toContain('--color-card: #FFFFFF;');
    expect(css).toContain('--color-ink: #0F172A;');
    // âmbar-400/500 em oklch, exatamente como o Tailwind 4 gera
    expect(css).toContain('--color-accent: oklch(82.8% 0.189 84.429);');
    expect(css).toContain('--color-accent-strong: oklch(76.9% 0.188 70.08);');
    expect(css).toContain('--radius-card: 1rem;');
    expect(css).toContain('--radius-sheet: 28px;');
    expect(css).toContain("--font-numbers: 'Sora Variable'");
  });

  test('tema escuro é redefinição de token, sem remapear utilitário', () => {
    expect(css).toContain('--color-surface: #0C1017;');
    expect(css).toContain('--color-card: #161D2B;');
    expect(css).not.toMatch(/html\.dark \.(bg|text|border|ring|divide)-/);
  });

  test('só duas famílias de fonte: Sora (títulos/números) e Plus Jakarta (texto)', () => {
    expect(css).toContain("--font-display: 'Sora Variable'");
    expect(css).toContain("--font-sans: 'Plus Jakarta Sans Variable'");
    expect(css).not.toContain('Outfit');
    const main = readFileSync(join(root, 'main.tsx'), 'utf8');
    const imports = main.match(/@fontsource-variable\/[a-z-]+/g) ?? [];
    expect(imports.sort()).toEqual([
      '@fontsource-variable/plus-jakarta-sans',
      '@fontsource-variable/sora',
    ]);
    const pkg = readFileSync(join(root, '..', 'package.json'), 'utf8');
    expect(pkg).not.toContain('outfit');
    // valores em R$ alinhados
    expect(css).toContain('font-variant-numeric: tabular-nums;');
  });

  test('componentes sem hex arbitrário nem cor nomeada solta', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(root)) {
      const text = readFileSync(file, 'utf8');
      const hits = text.match(
        /(?:bg|text|border|ring|divide|placeholder|accent|shadow)-\[#[0-9A-Fa-f]{6}\]|\b(?:bg|text|border|ring|divide|placeholder|accent|shadow)-(?:amber|slate|emerald|rose|orange|white|black)(?:-\d+)?\b/g
      );
      if (hits) offenders.push(`${file}: ${[...new Set(hits)].join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });

  test('verde/vermelho financeiro só significa entrada/saída', () => {
    // income/expense só em contexto financeiro; sucesso/erro/excluir
    // usam success/danger (mesmos valores, papel separado).
    const financial = new Set([
      'components/views/OverviewView.tsx',
      'components/views/overview/BalanceHero.tsx',
      'components/views/overview/OverviewSections.tsx',
      'components/views/overview/KpiStrip.tsx',
      'components/views/TransactionsView.tsx',
      'components/views/transactions/TransactionsToolbar.tsx',
      'components/views/AccountsAndCardsView.tsx',
      'components/views/BudgetsAndGoalsView.tsx',
      'components/views/FinancialCalendarView.tsx',
      'components/views/profile/CategoriasSection.tsx',
      'components/MonthlyEvolutionChart.tsx',
      'components/QuickEntryBar.tsx',
      'components/SpeedDial.tsx',
      'components/RemindersCard.tsx',
      'components/StatementImportModal.tsx',
      'components/WelcomeScreen.tsx',
    ]);
    const offenders: string[] = [];
    for (const file of sourceFiles(root)) {
      const rel = file.slice(root.length);
      if (financial.has(rel)) continue;
      const hits = readFileSync(file, 'utf8').match(
        /\b(?:bg|text|border|ring|divide|hover:bg|hover:text|hover:border|focus:border|focus:ring)-(?:income|expense)(?:-[a-z-]+)?\b/g
      );
      if (hits) offenders.push(`${rel}: ${[...new Set(hits)].join(', ')}`);
    }
    expect(offenders).toEqual([]);
    expect(css).toContain('--color-success: var(--color-income);');
    expect(css).toContain('--color-danger: var(--color-expense);');
  });
});
