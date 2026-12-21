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
    expect(sidebar).toContain('pb-[calc(env(safe-area-inset-bottom)+0.375rem)]');
    // Botão central abre o leque (speed dial) com os 4 modos; cada
    // opção abre o modal já no modo certo via openCreateTransaction.
    const dial = read('src/components/SpeedDial.tsx');
    expect(sidebar).toContain('<SpeedDial onSelect={onNewTransaction} />');
    expect(dial).toContain('aria-haspopup="menu"');
    expect(dial).toContain('h-14 w-14');
    expect(read('src/App.tsx')).toContain(
      'onNewTransaction={openCreateTransaction}'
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

  test('Principal sem TopBar soma safe-area do topo (saudação não embaça)', () => {
    // Regressão (print do Deyvid, 2026-12-17): avatar/"Olá" desfocados
    // e o resto nítido. Causa: viewport-fit=cover + Principal sem
    // TopBar + main só com pt-4 = saudação sob a barra de status do
    // iPhone, que o iOS mostra embaçada. O main precisa somar o
    // inset do topo só na Principal (nas outras abas a TopBar sticky
    // já cobre; somar de novo duplicaria o respiro).
    const app = read('src/App.tsx');
    expect(app).toContain("activeSection !== 'overview'");
    expect(app).toContain(
      'pt-[calc(env(safe-area-inset-top)+1rem)]'
    );
    expect(app).toContain(
      'sm:pt-[calc(env(safe-area-inset-top)+1.5rem)]'
    );
    // Vizinhos da mesma classe: modal alto não encosta o topo na
    // barra de status.
    const css = read('src/index.css');
    expect(css).toContain(
      'padding-top: calc(env(safe-area-inset-top, 0px) + 0.75rem)'
    );
    expect(css).toContain(
      'padding-top: calc(env(safe-area-inset-top, 0px) + 1rem)'
    );
    // Sem hambúrguer/drawer (pedido do Deyvid, 2026-12-21): abaixo do
    // desktop quem navega é a barra inferior — inclusive no tablet,
    // onde o drawer era a única navegação.
    expect(read('src/components/TopBar.tsx')).not.toContain(
      'Abrir menu de navegação'
    );
    expect(read('src/components/Sidebar.tsx')).toContain(
      'lg:hidden fixed bottom-0'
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
