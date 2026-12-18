import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

// Revisão de contraste dos elementos novos (marcador de ritmo, selos,
// "perto do limite", chips, segmentado, menu, toast) nos temas claro
// e escuro. Razões WCAG calculadas de verdade; os pares abaixo são as
// cores efetivas (incl. remapeamentos html.dark e tints com alpha já
// compostos sobre o card escuro #161D2B).

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
};
const composite = (fg: string, alpha: number, bg: string): Rgb => {
  const f = rgb(fg);
  const b = rgb(bg);
  const channel = (fv: number, bv: number) =>
    Math.round(fv * alpha + bv * (1 - alpha));
  return [channel(f[0], b[0]), channel(f[1], b[1]), channel(f[2], b[2])];
};
const luminance = (c: Rgb) => {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2])
  );
};
const ratio = (a: string | Rgb, b: string | Rgb) => {
  const la = luminance(typeof a === 'string' ? rgb(a) : a);
  const lb = luminance(typeof b === 'string' ? rgb(b) : b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

// Token real do CSS (não hex pretendido): lê --color-<nome> do
// @theme claro e converte oklch/hex para sRGB, para o teste
// quebrar se o valor do token regredir de tom.
const cssText = readFileSync(
  new URL('../src/index.css', import.meta.url),
  'utf8'
);
const oklchToRgb = (l: number, c: number, hDeg: number): Rgb => {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const lms = [
    (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
  ];
  const linear = [
    4.0767416621 * lms[0]! - 3.3077115913 * lms[1]! + 0.2309699292 * lms[2]!,
    -1.2684380046 * lms[0]! + 2.6097574011 * lms[1]! - 0.3413193965 * lms[2]!,
    -0.0041960863 * lms[0]! - 0.7034186147 * lms[1]! + 1.707614701 * lms[2]!,
  ];
  return linear.map((v) => {
    const srgb =
      v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, srgb)) * 255);
  }) as Rgb;
};
const lightToken = (name: string): Rgb => {
  const match = cssText.match(
    new RegExp(`--color-${name}:\\s*([^;]+);`)
  );
  if (!match?.[1]) throw new Error(`token --color-${name} não encontrado`);
  const value = match[1].trim();
  const oklch = value.match(
    /oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)/
  );
  if (oklch) {
    return oklchToRgb(
      Number(oklch[1]) / 100,
      Number(oklch[2]),
      Number(oklch[3])
    );
  }
  if (value.startsWith('#')) return rgb(value);
  throw new Error(`token --color-${name} em formato não suportado: ${value}`);
};

const CARD_DARK = '#161D2B';
const amber50Dark = composite('#F59E0B', 0.12, CARD_DARK);
const orange50Dark = composite('#EA580C', 0.14, CARD_DARK);
const rose50Dark = composite('#F43F5E', 0.12, CARD_DARK);
const emerald50Dark = composite('#10B981', 0.12, CARD_DARK);

describe('contraste — texto ≥ 4,5:1 nos dois temas', () => {
  const textPairs: Array<[string, string | Rgb, string | Rgb]> = [
    // claro
    ['Atenção orange-700/branco', '#C2410C', '#FFFFFF'],
    ['selo Atrasado rose-700/rose-50', '#BE123C', '#FFF1F2'],
    ['selo Vence hoje #92400E/amber-50', '#92400E', '#FFFBEB'],
    ['chip de filtro #92400E/amber-50', '#92400E', '#FFFBEB'],
    ['segmentado não-selecionado', '#475569', '#F1F5F9'],
    ['menu excluir rose-700/branco', '#BE123C', '#FFFFFF'],
    ['chip situação pago emerald-700/50', '#047857', '#ECFDF5'],
    ['chip situação pendente amber-800/50', '#92400E', '#FFFBEB'],
    ['banner sem orçamento orange-700/50', '#C2410C', '#FFF7ED'],
    ['dashboard Estourou rose-700/branco', '#BE123C', '#FFFFFF'],
    ['toast branco/slate-900', '#FFFFFF', '#0F172A'],
    ['toast Desfazer slate-950/amber-400', '#020617', '#FBBF24'],
    ['tema subtítulo ink-faint/amber-50', '#5F7186', '#FFFBEB'],
    // texto cinza sobre os fundos reais (ink-faint escurecido)
    ['ink-faint #5F7186/off-white', '#5F7186', '#F7F7F4'],
    ['ink-faint #5F7186/surface-muted', '#5F7186', '#F1F5F9'],
    ['ink-muted #475569/off-white', '#475569', '#F7F7F4'],
    // tokens *-text-strong/-bright como texto pequeno (um tom abaixo)
    // token real lido do CSS: se regredir para amber-600, quebra
    ['accent-text-strong (token)/branco', lightToken('accent-text-strong'), '#FFFFFF'],
    ['accent-text-strong (token)/accent-tint', lightToken('accent-text-strong'), '#FFFBEB'],
    ['accent-text-hover-soft (token)/branco', lightToken('accent-text-hover-soft'), '#FFFFFF'],
    ['income/success-text-bright emerald-700/branco', '#047857', '#FFFFFF'],
    ['expense/danger-text-bright rose-700/off-white', '#BE123C', '#F7F7F4'],
    ['botão perigo branco/rose-600', '#FFFFFF', '#E11D48'],
    ['botão perigo hover branco/rose-700', '#FFFFFF', '#BE123C'],
    // banner de sync (danger-text sobre danger-tint)
    ['banner sync rose-700/rose-50', '#BE123C', '#FFF1F2'],
    // tooltip do donut (ink/ink-muted sobre surface)
    ['tooltip ink/surface', '#0F172A', '#F7F7F4'],
    ['tooltip ink-muted/surface', '#475569', '#F7F7F4'],
    // escuro (cores remapeadas em html.dark)
    ['Atenção #FB923C/card', '#FB923C', CARD_DARK],
    ['selo Atrasado #FB7185/tint rose', '#FB7185', rose50Dark],
    ['selo Vence hoje #FCD34D/tint âmbar', '#FCD34D', amber50Dark],
    ['segmentado não-selecionado escuro', '#A9B8CC', '#232F45'],
    ['menu excluir #FB7185/card', '#FB7185', CARD_DARK],
    ['chip situação pago #34D399/tint', '#34D399', emerald50Dark],
    ['chip situação pendente #FBBF24/tint', '#FBBF24', amber50Dark],
    ['banner sem orçamento #FB923C/tint', '#FB923C', orange50Dark],
    ['toast branco/#334155', '#FFFFFF', '#334155'],
    ['tema subtítulo #94A3B8/tint âmbar', '#94A3B8', amber50Dark],
    ['ink-faint escuro #94A3B8/card', '#94A3B8', CARD_DARK],
    ['ink-faint escuro #94A3B8/surface-muted escuro', '#94A3B8', '#232F45'],
    ['placeholder escuro #7D8EA6/surface-subtle escuro', '#7D8EA6', '#1B2436'],
    ['banner sync escuro #FB7185/tint rose', '#FB7185', rose50Dark],
    ['tooltip escuro ink/surface', '#F1F5F9', '#0C1017'],
    ['tooltip escuro ink-muted/surface', '#A9B8CC', '#0C1017'],
  ];
  for (const [name, fg, bg] of textPairs) {
    test(name, () => expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5));
  }
});

describe('contraste — gráfico ≥ 3:1 (marcador, barras, anéis)', () => {
  test('marcador de ritmo: núcleo contra as barras', () => {
    for (const bar of ['#F59E0B', '#EA580C', '#E11D48']) {
      expect(ratio('#0F172A', bar)).toBeGreaterThanOrEqual(3);
    }
  });
  test('marcador de ritmo: anel branco contra trilho/card escuros', () => {
    expect(ratio('#FFFFFF', '#2A3850')).toBeGreaterThanOrEqual(3);
    expect(ratio('#FFFFFF', CARD_DARK)).toBeGreaterThanOrEqual(3);
  });
  test('borda interna das barras no claro contra os trilhos', () => {
    for (const fill of ['#F59E0B', '#FBBF24', '#EA580C', '#10B981', '#E11D48']) {
      const edge = composite('#0F172A', 0.45, fill);
      expect(ratio(edge, '#E2E8F0')).toBeGreaterThanOrEqual(3);
      expect(ratio(edge, '#F1F5F9')).toBeGreaterThanOrEqual(3);
    }
  });
  test('borda interna das barras no escuro contra os trilhos', () => {
    for (const fill of ['#F59E0B', '#EA580C', '#E11D48', '#10B981', '#F43F5E']) {
      const edge = composite('#FFFFFF', 0.35, fill);
      expect(ratio(edge, '#2A3850')).toBeGreaterThanOrEqual(3);
      expect(ratio(edge, '#232F45')).toBeGreaterThanOrEqual(3);
    }
  });
  test('anel do segmentado selecionado contra o trilho', () => {
    expect(ratio('#64748B', '#F1F5F9')).toBeGreaterThanOrEqual(3);
    expect(ratio('#94A3B8', '#232F45')).toBeGreaterThanOrEqual(3);
  });
});

describe('contraste — mecanismos presentes no código', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  const budgets = readFileSync(
    new URL('../src/components/views/BudgetsAndGoalsView.tsx', import.meta.url),
    'utf8'
  );
  const transactions = readFileSync(
    new URL('../src/components/ui/Button.tsx', import.meta.url),
    'utf8'
  );

  test('marcador em dois tons, sem cair no remapeamento de botão', () => {
    expect(css).toContain('.lumen-pace-marker');
    expect(budgets).toContain('lumen-pace-marker');
    expect(budgets).not.toContain('rounded-full bg-primary"');
  });
  test('barra "perto do limite" listrada (diferença além da cor)', () => {
    expect(css).toContain('.lumen-bar-attention');
    expect(budgets).toContain('bg-attention lumen-bar-attention');
    // token de atenção = orange-600 do Tailwind (mesmo valor de antes)
    expect(css).toContain('--color-attention: oklch(64.6% 0.222 41.116);');
  });
  test('bordas internas das barras nos dois temas', () => {
    expect(css).toContain('inset 0 0 0 1px rgba(15, 23, 42, 0.45)');
    expect(css).toContain('html.dark .lumen-progress-bar');
    expect(css).toContain('inset 0 0 0 1px rgba(255, 255, 255, 0.35)');
  });
  test('logo: centro slate remapeia no escuro (não some no fundo)', () => {
    expect(css).toContain('html.dark svg [fill="#0F172A"]');
  });
  test('segmentado selecionado com anel nos dois temas', () => {
    expect(transactions).toContain('ring-1 ring-inset ring-ink-faint');
    expect(css).toContain('--color-ink-faint: #94A3B8;');
  });
});

describe('contraste — ícones de categoria ≥ 3:1 nos dois temas', () => {
  // Mesmas cores de CATEGORY_COLORS + paleta personalizada
  // (src/utils/formatters.ts). Claro: cor sobre ela mesma a 10%
  // sobre branco. Escuro: cor clareada com 50% de branco
  // (.lumen-cat-icon em index.css; mistura sRGB aqui aproxima o
  // color-mix em oklab) sobre ela mesma a 22% sobre o card escuro.
  const categoryColors = [
    '#059669', '#0F172A', '#0284C7', '#E11D48', '#7C3AED', '#C2410C',
    '#6366F1', '#B45309', '#475569', '#0D9488', '#334155', '#15803D',
    '#78716C', '#0F766E',
    '#BE123C', '#1D4ED8', '#A21CAF', '#0369A1', '#4D7C0F',
  ];
  for (const color of categoryColors) {
    test(`categoria ${color}`, () => {
      expect(ratio(color, composite(color, 0.1, '#FFFFFF'))).toBeGreaterThanOrEqual(3);
      const lightened = composite('#FFFFFF', 0.5, color);
      expect(
        ratio(lightened, composite(color, 0.22, CARD_DARK))
      ).toBeGreaterThanOrEqual(3);
    });
  }
  test('mecanismo de clareamento no escuro presente no CSS', () => {
    const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
    expect(css).toContain('.lumen-cat-icon');
    expect(css).toContain('html.dark .lumen-cat-icon');
    expect(css).toContain('color-mix(in oklab, var(--lumen-cat) 50%, white)');
    expect(css).toContain('--color-ink-faint: #5F7186;');
  });
});
