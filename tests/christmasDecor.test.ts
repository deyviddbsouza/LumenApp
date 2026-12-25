import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  CHRISTMAS_DECOR_ENABLED,
  isChristmasSeason,
} from '../src/utils/christmasSeason';

const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('enfeites de Natal', () => {
  test('época: liga 1–26 de dezembro, desliga fora', () => {
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 25))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 26))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 27))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 11, 31))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isChristmasSeason(new Date(2027, 0, 1))).toBe(false);
    expect(isChristmasSeason(new Date(2026, 6, 15))).toBe(false);
  });

  test('flag desligada apaga mesmo na época', () => {
    expect(CHRISTMAS_DECOR_ENABLED).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 25), false)).toBe(false);
  });

  test('reduced-motion desliga brilho, balanço e neve; aba oculta pausa', () => {
    const css = read('src/index.css');
    expect(css).toContain('@keyframes lumen-float-twinkle');
    expect(css).toContain('@keyframes lumen-float-sway');
    expect(css).toContain('@keyframes lumen-float-snowfall');
    expect(css).toContain('@keyframes lumen-float-snowfall-card');
    const reduced = css.slice(
      css.indexOf('.lumen-christmas-bulb {\n  transform-box')
    );
    expect(reduced).toContain('@media (prefers-reduced-motion: reduce)');
    expect(reduced).toContain('animation: none !important;');
    expect(reduced).toContain('.lumen-christmas-sway');
    expect(reduced).toContain('.lumen-christmas-snow-card');
    expect(css).toContain('html.lumen-page-hidden .lumen-christmas-bulb');
    expect(css).toContain('html.lumen-page-hidden .lumen-christmas-sway');
    expect(css).toContain('html.lumen-page-hidden .lumen-christmas-snow');
    expect(css).toContain(
      'html.lumen-page-hidden .lumen-christmas-snow-card'
    );
  });

  test('cores sazonais são token, com variante no tema escuro', () => {
    const css = read('src/index.css');
    expect(css).toContain('--color-season-pine: #2F6B4F;');
    expect(css).toContain('--color-season-berry: #C2433B;');
    expect(css).toContain('--color-season-pine: #5FA883;');
    expect(css).toContain('--color-season-berry: #E07A72;');
    const decor = read('src/components/ChristmasDecor.tsx');
    expect(decor).toContain('var(--color-season-pine)');
    expect(decor).toContain('var(--color-accent-strong)');
    // Sem verde/vermelho financeiro: enfeite não é entrada/saída.
    expect(decor).not.toMatch(/\b(?:bg|text|border)-(?:income|expense)/);
  });

  test('ligado na Principal e no login, sem mexer na ordem da home', () => {
    const hero = read('src/components/views/overview/BalanceHero.tsx');
    expect(hero).toContain('<ChristmasLights');
    expect(hero).toContain('<ChristmasWreath');
    expect(hero).toContain('<ChristmasTree');
    expect(hero).toContain('<ChristmasSantaHat');
    // Neve atrás do conteúdo do card, nunca sobre os números.
    expect(hero).toContain('<ChristmasSnow variant="card" className="-z-10"');
    expect(hero).toContain('relative isolate overflow-hidden');
    expect(hero).toContain('className="order-1 md:col-span-2');
    const backdrop = read('src/components/auth/AuthBackdrop.tsx');
    expect(backdrop).toContain('<ChristmasLights');
    expect(backdrop).toContain('<ChristmasSnow');
    expect(backdrop).toContain('<ChristmasTree');
    expect(backdrop).toContain('env(safe-area-inset-top)');
  });

  test('franja leve nas outras telas: TopBar, barra inferior e sidebar', () => {
    const topBar = read('src/components/TopBar.tsx');
    expect(topBar).toContain('<ChristmasLights className="absolute inset-x-0 -bottom-5 h-6"');
    const sidebar = read('src/components/Sidebar.tsx');
    // Barra inferior: franja na borda de cima, abaixo do leque/modal.
    expect(sidebar).toContain('<ChristmasLights className="absolute inset-x-0 -top-5 h-6"');
    expect(sidebar).toContain('z-30');
    // Sidebar desktop: fio sob a marca, gorro no avatar, árvore.
    expect(sidebar).toContain('<ChristmasSantaHat');
    expect(sidebar).toContain('<ChristmasTree');
  });
});
