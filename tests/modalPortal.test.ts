import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Regressão: o modal "Importar extrato" abria atrás da barra de
// navegação inferior e o backdrop não cobria o seletor de mês.
// Causa: ele renderizava dentro da aba, cujo wrapper .animate-view-in
// mantinha transform (animation-fill-mode: both) — ancestral com
// transform vira a referência do `fixed inset-0` e cria stacking
// context abaixo da navegação. Correção: todo modal/folha renderiza
// via ModalPortal (document.body) e as animações de entrada usam
// fill backwards (estado final = natural, sem transform retido).
const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const MODAL_FILES = [
  'src/components/StatementImportModal.tsx',
  'src/components/TransactionModal.tsx',
  'src/components/ConfirmDialog.tsx',
  'src/components/modals/AccountModal.tsx',
  'src/components/modals/CardModal.tsx',
  'src/components/modals/PlanningModals.tsx',
  'src/components/views/AccountsAndCardsView.tsx',
  'src/components/PWAInstallButton.tsx',
  'src/components/InstallInvite.tsx',
  'src/components/ErrorBoundary.tsx',
];

describe('modais fora da árvore da aba (portal)', () => {
  test('ModalPortal renderiza no document.body', () => {
    const src = read('src/components/ModalPortal.tsx');
    expect(src).toContain('createPortal');
    expect(src).toContain('document.body');
  });

  test('todo backdrop de modal está dentro de <ModalPortal>', () => {
    for (const file of MODAL_FILES) {
      const src = read(file);
      const backdrops = src.match(/lumen-modal-backdrop fixed inset-0/g) ?? [];
      const portals = src.match(/<ModalPortal>/g) ?? [];
      // ErrorBoundary (variante modal) não usa a classe do backdrop
      if (file.endsWith('ErrorBoundary.tsx')) {
        expect(portals.length).toBe(1);
      } else {
        expect(backdrops.length).toBeGreaterThan(0);
        expect(portals.length).toBe(backdrops.length);
      }
    }
  });

  test('animações de entrada não retêm transform (fill backwards)', () => {
    const css = read('src/index.css');
    for (const cls of [
      'animate-view-in',
      'animate-sheet-in',
      'animate-toast-in',
      'animate-backdrop-in',
    ]) {
      const line = css
        .split('\n')
        .find((l) => l.startsWith(`.${cls} {`));
      expect(line).toBeDefined();
      expect(line).toContain('backwards');
      expect(line).not.toContain(' both');
    }
  });
});
