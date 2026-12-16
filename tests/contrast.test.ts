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
    ['tema subtítulo #64748B/amber-50', '#64748B', '#FFFBEB'],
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
    new URL('../src/components/views/TransactionsView.tsx', import.meta.url),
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
  test('segmentado selecionado com anel nos dois temas', () => {
    expect(transactions).toContain('ring-1 ring-inset ring-ink-faint');
    expect(css).toContain('--color-ink-faint: #94A3B8;');
  });
});
