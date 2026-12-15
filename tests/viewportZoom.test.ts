import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Regressão: o iOS dá zoom ao focar campo com fonte < 16px e a página
// fica ampliada (usuário precisava "pinçar" pra organizar a tela).
// A regra anti-zoom precisa ficar FORA de @layer — dentro de
// @layer base ela perde para as utilities text-sm dos campos.
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('viewport / zoom no celular', () => {
  test('meta viewport correta e sem travar o zoom do usuário', () => {
    expect(html).toContain('width=device-width, initial-scale=1.0, viewport-fit=cover');
    expect(html).not.toContain('maximum-scale');
    expect(html).not.toContain('user-scalable=no');
  });

  test('campos com 16px no toque, regra fora de @layer', () => {
    const rule = css.indexOf('@media (pointer: coarse)');
    expect(rule).toBeGreaterThan(-1);
    expect(css.slice(rule)).toContain('font-size: 16px');
    // A regra vem depois do fechamento do @layer base (antes de .tabular-nums)
    expect(rule).toBeLessThan(css.indexOf('.tabular-nums'));
    expect(css.slice(0, rule)).not.toContain('@media (pointer: coarse)');
  });

  test('text-size-adjust e overflow-x travados', () => {
    expect(css).toContain('-webkit-text-size-adjust: 100%');
    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('touch-action: manipulation');
  });
});
