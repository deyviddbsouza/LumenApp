import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';

// Movimento discreto: transições de interface entre 150–250ms com um
// easing só, prefers-reduced-motion em tudo (CSS e JS) e animações
// infinitas pausadas com a aba oculta. Exceções justificadas: splash
// (1×/dia), count-up do saldo (400ms) e fundo ambiente do login.
const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const css = read('src/index.css');
const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

function srcFiles(dir = 'src'): string[] {
  return readdirSync(new URL(`../${dir}`, import.meta.url), {
    withFileTypes: true,
  }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return srcFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('movimento discreto', () => {
  test('entradas de interface entre 150–250ms, easing único', () => {
    for (const [classe, segundos] of [
      ['animate-view-in', '0.2'],
      ['animate-sheet-in', '0.25'],
      ['animate-toast-in', '0.2'],
      ['animate-backdrop-in', '0.2'],
    ] as const) {
      expect(css).toContain(
        `.${classe} { animation: lumen-${classe.replace('animate-', '')} ${segundos}s ${EASING} backwards; }`
      );
    }
    expect(css).toContain(`animation: lumen-card-in 0.25s ${EASING} backwards;`);
    expect(css).toContain(`animation: lumen-progress-in 0.25s ${EASING} backwards;`);
    expect(css).toContain(`transition: width 0.25s ${EASING};`);
    // Utilities transition-* do Tailwind herdam duração/curva padrão.
    expect(css).toContain('--default-transition-duration: 150ms;');
    expect(css).toContain(`--default-transition-timing-function: ${EASING};`);
    // Nenhuma duração de interface acima de 250ms fora das exceções
    // (splash lumen-intro-* e ambiente infinito do login).
    const duracoes = [...css.matchAll(/(?:animation|transition):[^;]*?(\d+(?:\.\d+)?)s/g)]
      .map((m) => ({ trecho: m[0], segundos: Number(m[1]) }))
      .filter(({ trecho }) => !/lumen-(intro|float|chart|bar-grow)/.test(trecho));
    for (const { segundos } of duracoes) {
      expect(segundos).toBeLessThanOrEqual(0.25);
      expect(segundos).toBeGreaterThanOrEqual(0.15);
    }
    // Stagger curto: último delay ≤180ms.
    const delays = [...css.matchAll(/\.lumen-stagger[^{]*\{ animation-delay: (\d+)ms; \}/g)]
      .map((m) => Number(m[1]));
    expect(Math.max(...delays)).toBeLessThanOrEqual(180);
  });

  test('nenhuma utility duration-* acima de 250ms no JSX', () => {
    for (const file of srcFiles()) {
      for (const m of read(file).matchAll(/duration-(\d+)/g)) {
        expect(Number(m[1])).toBeLessThanOrEqual(250);
      }
    }
  });

  test('prefers-reduced-motion: CSS global, delays zerados, sem scroll suave', () => {
    expect(css).toContain('animation-duration: 0.01ms !important;');
    expect(css).toContain('animation-delay: 0ms !important;');
    expect(css).toContain('transition-duration: 0.01ms !important;');
    expect(css).toContain('transition-delay: 0ms !important;');
    expect(css).toContain('scroll-behavior: auto;');
  });

  test('prefers-reduced-motion no JS: count-up, carrossel, splash e scrolls', () => {
    for (const file of [
      'src/components/useCountUp.ts',
      'src/components/WelcomeScreen.tsx',
      'src/components/IntroSplash.tsx',
      'src/components/useModalA11y.ts',
      'src/components/views/profile/useProfileForm.ts',
    ]) {
      expect(read(file)).toContain("'(prefers-reduced-motion: reduce)'");
    }
    // Scroll suave em JS sempre condicionado (nunca 'smooth' direto).
    for (const file of srcFiles()) {
      expect(read(file)).not.toContain("behavior: 'smooth'");
    }
  });

  test('count-up discreto (400ms) e fade da splash alinhado ao CSS', () => {
    expect(read('src/components/useCountUp.ts')).toContain('durationMs = 400');
    expect(read('src/utils/introTiming.ts')).toContain(
      'INTRO_FADE_OUT_MS = 250'
    );
    expect(css).toContain(`transition: opacity 0.25s ${EASING};`);
  });

  test('animações infinitas pausam com a aba oculta', () => {
    for (const classe of [
      'animate-float',
      'animate-float-slow',
      'animate-chart-draw',
      'animate-bar-grow',
      'animate-pulse',
      'animate-spin',
    ]) {
      expect(css).toContain(`html.lumen-page-hidden .${classe}`);
    }
    expect(css).toContain('animation-play-state: paused;');
    expect(read('src/App.tsx')).toContain('usePageVisibility();');
    // Carrossel de boas-vindas não avança com a aba oculta.
    expect(read('src/components/WelcomeScreen.tsx')).toContain(
      'if (document.hidden) return;'
    );
  });
});
