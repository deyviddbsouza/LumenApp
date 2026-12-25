import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import {
  ChristmasLights,
  ChristmasSantaHat,
  ChristmasSnow,
  ChristmasTree,
  ChristmasWreath,
} from '../../src/components/ChristmasDecor';

const NATAL = new Date(2026, 11, 25);
const FORA = new Date(2026, 6, 15);

const AllDecor = ({ now }: { now: Date }) => (
  <div>
    <ChristmasLights now={now} />
    <ChristmasWreath now={now} />
    <ChristmasTree now={now} />
    <ChristmasSantaHat now={now} />
    <ChristmasSnow now={now} />
    <ChristmasSnow now={now} variant="card" className="-z-10" />
  </div>
);

describe('enfeites de Natal (interface)', () => {
  test('na época: luzinhas, guirlanda, árvore, gorro e neve decorativos', () => {
    const { container } = render(<AllDecor now={NATAL} />);
    for (const kind of ['lights', 'wreath', 'tree', 'hat']) {
      const el = container.querySelector(
        `[data-christmas-decor="${kind}"]`
      );
      expect(el).toBeTruthy();
      expect(el?.getAttribute('aria-hidden')).toBe('true');
      expect(el?.getAttribute('class')).toContain('pointer-events-none');
    }
    // Neve do login e neve do card, ambas atrás do conteúdo.
    const snows = container.querySelectorAll(
      '[data-christmas-decor="snow"]'
    );
    expect(snows).toHaveLength(2);
    for (const snow of snows) {
      expect(snow.getAttribute('aria-hidden')).toBe('true');
      expect(snow.getAttribute('class')).toContain('pointer-events-none');
    }
    expect(
      container.querySelector('[data-christmas-variant="card"]')
    ).toBeTruthy();
    // Fio repetido em arcos com enfeite pendurado balançando.
    expect(
      container.querySelectorAll('.lumen-christmas-sway').length
    ).toBeGreaterThan(0);
    // Nenhum alvo interativo novo.
    expect(container.querySelectorAll('button, a, input')).toHaveLength(0);
  });

  test('fora da época: zero impacto visual', () => {
    const { container } = render(<AllDecor now={FORA} />);
    expect(container.querySelectorAll('[data-christmas-decor]')).toHaveLength(
      0
    );
    expect(container.textContent).toBe('');
  });
});
