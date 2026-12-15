/**
 * Interface: esqueletos de carregamento por tela (fallback do Suspense
 * das abas lazy e do carregamento de dados). Cada aba tem o seu layout,
 * com aria-busy, anúncio para leitor de tela e pulso só com movimento
 * permitido (motion-safe).
 */
import { describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { ViewSkeleton } from '../../src/components/ViewSkeleton';
import type { SectionId } from '../../src/types/lumen';

const SECTIONS: Array<[SectionId, string]> = [
  ['overview', 'Carregando a tela principal…'],
  ['transactions', 'Carregando Transações…'],
  ['accounts', 'Carregando Contas e Cartões…'],
  ['budgets', 'Carregando Planejamento…'],
  ['profile', 'Carregando Mais…'],
];

describe('ViewSkeleton (interface)', () => {
  for (const [section, label] of SECTIONS) {
    test(`${section}: aria-busy, anúncio sr-only e barras decorativas`, () => {
      const { container } = render(<ViewSkeleton section={section} />);

      const busy = container.querySelector('[aria-busy="true"]');
      expect(busy).toBeTruthy();

      const announcement = screen.getByRole('status');
      expect(announcement.textContent).toBe(label);
      expect(announcement.className).toContain('sr-only');

      // Barras são decorativas: fora da árvore de acessibilidade.
      const decorative = container.querySelector('[aria-hidden="true"]');
      expect(decorative).toBeTruthy();
      expect(decorative!.querySelectorAll('.bg-\\[\\#E2E8F0\\]').length)
        .toBeGreaterThan(3);

      // Pulso só com movimento permitido; nada de animate-pulse puro
      // (reduced-motion não pode pulsar).
      const pulsing = container.querySelectorAll(
        '.motion-safe\\:animate-pulse'
      );
      expect(pulsing.length).toBeGreaterThan(3);
      for (const el of container.querySelectorAll('*')) {
        const classes = el.className.split(/\s+/);
        expect(classes).not.toContain('animate-pulse');
      }
    });
  }

  test('linhas de lista têm altura próxima da real (~110 px)', () => {
    const { container } = render(<ViewSkeleton section="transactions" />);
    expect(
      container.querySelectorAll('.min-h-\\[110px\\]').length
    ).toBeGreaterThanOrEqual(4);
  });
});
