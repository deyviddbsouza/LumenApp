import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  NEW_YEAR_DECOR_ENABLED,
  isNewYearSeason,
  newYearCelebrationYear,
} from '../src/utils/newYearSeason';
import { isChristmasSeason } from '../src/utils/christmasSeason';

const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('enfeites de Ano Novo', () => {
  test('época: liga 27/dez–2/jan, desliga fora, dos dois lados do ano', () => {
    expect(isNewYearSeason(new Date(2026, 11, 26))).toBe(false);
    expect(isNewYearSeason(new Date(2026, 11, 27))).toBe(true);
    expect(isNewYearSeason(new Date(2026, 11, 31))).toBe(true);
    expect(isNewYearSeason(new Date(2027, 0, 1))).toBe(true);
    expect(isNewYearSeason(new Date(2027, 0, 2))).toBe(true);
    expect(isNewYearSeason(new Date(2027, 0, 3))).toBe(false);
    expect(isNewYearSeason(new Date(2026, 6, 15))).toBe(false);
    expect(isNewYearSeason(new Date(2026, 10, 30))).toBe(false);
  });

  test('ano celebrado: dezembro mostra o que entra, janeiro o que começou', () => {
    expect(newYearCelebrationYear(new Date(2026, 11, 27))).toBe(2027);
    expect(newYearCelebrationYear(new Date(2026, 11, 31))).toBe(2027);
    expect(newYearCelebrationYear(new Date(2027, 0, 1))).toBe(2027);
    expect(newYearCelebrationYear(new Date(2027, 0, 2))).toBe(2027);
  });

  test('flag desligada apaga mesmo na época', () => {
    expect(NEW_YEAR_DECOR_ENABLED).toBe(true);
    expect(isNewYearSeason(new Date(2026, 11, 31), false)).toBe(false);
    expect(isNewYearSeason(new Date(2027, 0, 1), false)).toBe(false);
  });

  test('Natal intacto e sem sobreposição: 1–26/dez é só Natal', () => {
    expect(isChristmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 26))).toBe(true);
    expect(isChristmasSeason(new Date(2026, 11, 27))).toBe(false);
    for (let day = 1; day <= 31; day += 1) {
      const date = new Date(2026, 11, day);
      expect(isChristmasSeason(date) && isNewYearSeason(date)).toBe(false);
    }
    for (let day = 1; day <= 31; day += 1) {
      const date = new Date(2027, 0, day);
      expect(isChristmasSeason(date) && isNewYearSeason(date)).toBe(false);
    }
  });

  test('reduced-motion desliga brilho e pulso; aba oculta pausa', () => {
    const css = read('src/index.css');
    expect(css).toContain('@keyframes lumen-float-newyear-pulse');
    expect(css).toContain('.lumen-newyear-twinkle {');
    expect(css).toContain('.lumen-newyear-burst {');
    const reduced = css.slice(css.indexOf('.lumen-newyear-twinkle {'));
    expect(reduced).toContain('@media (prefers-reduced-motion: reduce)');
    expect(reduced).toContain('.lumen-newyear-burst');
    expect(reduced).toContain('animation: none !important;');
    expect(css).toContain('html.lumen-page-hidden .lumen-newyear-twinkle');
    expect(css).toContain('html.lumen-page-hidden .lumen-newyear-burst');
  });

  test('cores são token âmbar/ink/season, sem financeiro nem token novo', () => {
    const decor = read('src/components/NewYearDecor.tsx');
    expect(decor).toContain('var(--color-accent-strong)');
    expect(decor).toContain('var(--color-accent-deep)');
    expect(decor).toContain('var(--color-ink-faint)');
    expect(decor).toContain('var(--color-season-pine)');
    expect(decor).toContain('var(--color-season-berry)');
    // Sem verde/vermelho financeiro: enfeite não é entrada/saída.
    expect(decor).not.toMatch(/\b(?:bg|text|border)-(?:income|expense)/);
    // Sem neve: neve é do Natal.
    expect(decor).not.toContain('snow');
    expect(decor).not.toContain('Snow');
  });

  test('ligado na Principal e no login, nos lugares do Natal', () => {
    const hero = read('src/components/views/overview/BalanceHero.tsx');
    expect(hero).toContain('<NewYearSparkles');
    expect(hero).toContain('<NewYearBadge');
    expect(hero).toContain('<NewYearFireworks');
    expect(hero).toContain('<NewYearAvatarSparkle');
    // Brilhos atrás do conteúdo do card, nunca sobre os números.
    expect(hero).toContain(
      '<NewYearSparkleField variant="card" className="-z-10"'
    );
    expect(hero).toContain('relative isolate overflow-hidden');
    const backdrop = read('src/components/auth/AuthBackdrop.tsx');
    expect(backdrop).toContain('<NewYearSparkles');
    expect(backdrop).toContain('<NewYearSparkleField');
    expect(backdrop).toContain('<NewYearFireworks');
    expect(backdrop).toContain('env(safe-area-inset-top)');
  });

  test('franja leve nas outras telas: TopBar, barra inferior e sidebar', () => {
    const topBar = read('src/components/TopBar.tsx');
    expect(topBar).toContain(
      '<NewYearSparkles className="absolute inset-x-0 -bottom-5 h-6"'
    );
    const sidebar = read('src/components/Sidebar.tsx');
    // Barra inferior: franja na borda de cima, abaixo do leque/modal.
    expect(sidebar).toContain(
      '<NewYearSparkles className="absolute inset-x-0 -top-5 h-6"'
    );
    expect(sidebar).toContain('z-30');
    // Sidebar desktop: franja sob a marca, brilho no avatar, fogos.
    expect(sidebar).toContain('<NewYearAvatarSparkle');
    expect(sidebar).toContain('<NewYearFireworks');
  });
});
