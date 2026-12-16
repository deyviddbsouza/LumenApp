import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';

// Desempenho: pdfjs só sob demanda, bundle dividido por tela/modal,
// preload só do subset latin das duas fontes (font-display: swap).
const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function srcFiles(dir = 'src'): string[] {
  return readdirSync(new URL(`../${dir}`, import.meta.url), {
    withFileTypes: true,
  }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return srcFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('desempenho', () => {
  test('pdfjs só entra por import() dinâmico, fora do precache', () => {
    for (const file of srcFiles()) {
      const src = read(file);
      // Nenhum import estático do pdfjs em lugar nenhum.
      expect(src).not.toMatch(/^\s*import[^(']*from\s+'pdfjs-dist/m);
      if (src.includes('pdfjs-dist')) {
        expect(file).toBe('src/utils/pdfStatement.ts');
        expect(src).toContain("await import('pdfjs-dist/legacy/build/pdf.mjs')");
      }
    }
    // O modal só busca o leitor ao escolher um PDF.
    expect(read('src/components/StatementImportModal.tsx')).toContain(
      "await import('../utils/pdfStatement')"
    );
    // Chunks do pdfjs (lib, worker e o wrapper) fora do precache.
    const vite = read('vite.config.ts');
    for (const ignore of [
      "'**/pdf-*.js'",
      "'**/pdf.worker*.js'",
      "'**/pdfStatement-*.js'",
    ]) {
      expect(vite).toContain(ignore);
    }
  });

  test('bundle dividido por tela e modal pesado', () => {
    const app = read('src/App.tsx');
    for (const lazyImport of [
      "import('./components/AuthScreen')",
      "import('./components/EmailConfirmedScreen')",
      "import('./components/TransactionModal')",
      "import('./components/views/TransactionsView')",
      "import('./components/views/AccountsAndCardsView')",
      "import('./components/views/BudgetsAndGoalsView')",
      "import('./components/views/ProfileView')",
    ]) {
      expect(app).toContain(lazyImport);
    }
    // Nenhuma dessas telas entra por import estático no App.
    expect(app).not.toMatch(
      /^\s*import\s+\{[^}]*\}\s+from\s+'\.\/components\/(AuthScreen|EmailConfirmedScreen|TransactionModal)'/m
    );
    // Importação de extrato: chunk próprio, só ao abrir o modal.
    const transactions = read('src/components/views/TransactionsView.tsx');
    expect(transactions).toContain("import('../StatementImportModal')");
    expect(transactions).not.toMatch(
      /^\s*import\s+\{\s*StatementImportModal\s*\}/m
    );
    // A logo mora em arquivo próprio: quem só usa a marca não puxa a
    // tela de boas-vindas (carrossel) para o bundle inicial.
    expect(read('src/components/EmailConfirmedScreen.tsx')).toContain(
      "from './LumenLogo'"
    );
    expect(read('src/components/EmailConfirmedScreen.tsx')).not.toContain(
      'WelcomeScreen'
    );
    // React em chunk vendor próprio (cache entre deploys).
    expect(read('vite.config.ts')).toContain("name: 'react-vendor'");
  });

  test('preload só do subset latin das duas fontes, com swap', () => {
    const vite = read('vite.config.ts');
    expect(vite).toContain('preload-latin-fonts');
    // O filtro aceita latin e rejeita latin-ext/vietnamita/etc.
    expect(vite).toContain('-latin-wght-normal-');
    expect(vite).not.toContain('latin-ext-wght-normal-[');
    expect(vite).toContain("as: 'font'");
    expect(vite).toContain("crossorigin: 'anonymous'");
    // Só as duas famílias, hospedadas localmente.
    const main = read('src/main.tsx');
    expect(main.match(/@fontsource-variable\/[a-z-]+/g) ?? []).toEqual([
      '@fontsource-variable/plus-jakarta-sans',
      '@fontsource-variable/sora',
    ]);
    // font-display: swap nos @font-face das duas.
    for (const family of ['plus-jakarta-sans', 'sora']) {
      const css = read(`node_modules/@fontsource-variable/${family}/index.css`);
      const faces = css.match(/@font-face \{[^}]*\}/g) ?? [];
      expect(faces.length).toBeGreaterThan(0);
      for (const face of faces) {
        expect(face).toContain('font-display: swap;');
      }
    }
  });
});
