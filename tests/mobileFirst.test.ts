import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Mobile-first (PWA): alvos de toque ≥44px na navegação inferior,
// safe-area nos pontos fixos e teclado certo nos campos de valor.
const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('mobile-first', () => {
  test('navegação inferior: abas ≥52px, botão central 56px, safe-area', () => {
    const sidebar = read('src/components/Sidebar.tsx');
    expect(sidebar).toContain('min-h-[52px]');
    expect(sidebar).toContain('h-14 w-14');
    expect(sidebar).toContain('pb-[calc(env(safe-area-inset-bottom)+0.375rem)]');
    // Ação principal abre despesa pré-selecionada (App) e se anuncia assim.
    expect(sidebar).toContain('aria-label="Adicionar despesa"');
    expect(read('src/App.tsx')).toContain(
      "onNewTransaction={() => openCreateTransaction('expense')}"
    );
  });

  test('safe-area no topo, splash, login e confirmação', () => {
    expect(read('src/components/TopBar.tsx')).toContain(
      'env(safe-area-inset-top)'
    );
    const splash = read('src/components/IntroSplash.tsx');
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect(splash).toContain(`env(safe-area-inset-${side})`);
    }
    expect(read('src/components/AuthScreen.tsx')).toContain(
      'env(safe-area-inset-bottom)'
    );
    expect(read('src/components/EmailConfirmedScreen.tsx')).toContain(
      'env(safe-area-inset-bottom)'
    );
  });

  test('lançamento: valor decimal e categoria em folha inferior, sem select/chips', () => {
    const modal = read('src/components/TransactionModal.tsx');
    expect(modal).toContain('inputMode="decimal"');
    expect(modal).not.toContain('id="tx-category"');
    expect(modal).toContain('aria-haspopup="dialog"');
    expect(modal).toContain('<CategoryPickerSheet');
    const sheet = read('src/components/CategoryPickerSheet.tsx');
    expect(sheet).toContain('normalizeSearchText');
    expect(sheet).toContain('role="listbox"');
    expect(sheet).toContain('aria-selected={isSelected}');
    expect(sheet).toContain('min-h-[48px]');
    expect(sheet).toContain('env(safe-area-inset-bottom)');
  });

  test('dias do cartão com teclado numérico', () => {
    const card = read('src/components/modals/CardModal.tsx');
    expect(card.match(/inputMode="numeric"/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
