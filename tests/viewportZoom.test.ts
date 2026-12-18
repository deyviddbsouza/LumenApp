import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Regressão: o iOS dá zoom ao focar campo com fonte < 16px e a página
// fica ampliada (usuário precisava "pinçar" pra organizar a tela).
// A regra anti-zoom precisa ficar FORA de @layer — dentro de
// @layer base ela perde para as utilities text-sm dos campos.
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('viewport / zoom no celular', () => {
  test('meta viewport com maximum-scale (pinça quebrava o layout fixo)', () => {
    // Trade-off consciente (utils/pinchZoomGuard): o zoom do
    // navegador não reflui barra inferior/safe areas, só recorta.
    expect(html).toContain(
      'width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover'
    );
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
    expect(css).toContain('touch-action: pan-x pan-y');
  });
});

import {
  installPinchZoomGuard,
  preventGestureZoom,
  preventMultiTouchZoom,
} from '../src/utils/pinchZoomGuard';

describe('guarda de pinça (pinch zoom)', () => {
  test('gesture do iOS é cancelado; toque com 1 dedo rola livre', () => {
    let prevented = 0;
    preventGestureZoom({ preventDefault: () => prevented++ });
    preventMultiTouchZoom({
      touches: [{}, {}],
      preventDefault: () => prevented++,
    });
    preventMultiTouchZoom({
      touches: [{}],
      preventDefault: () => prevented++,
    });
    expect(prevented).toBe(2);
  });

  test('instala gesturestart/change/end + touchmove não-passivos', () => {
    const added: Array<[string, unknown]> = [];
    const removed: string[] = [];
    const target = {
      addEventListener: (type: string, _fn: unknown, options?: unknown) =>
        added.push([type, options]),
      removeEventListener: (type: string) => removed.push(type),
    } as unknown as Document;
    const uninstall = installPinchZoomGuard(target);
    expect(added.map(([type]) => type)).toEqual([
      'gesturestart',
      'gesturechange',
      'gestureend',
      'touchmove',
    ]);
    expect(
      added.every(
        ([, options]) =>
          (options as { passive?: boolean })?.passive === false
      )
    ).toBe(true);
    uninstall();
    expect(removed).toHaveLength(4);
  });
});
