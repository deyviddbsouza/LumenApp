import { describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import {
  NewYearAvatarSparkle,
  NewYearBadge,
  NewYearFireworks,
  NewYearSparkleField,
  NewYearSparkles,
} from '../../src/components/NewYearDecor';
import { ChristmasLights } from '../../src/components/ChristmasDecor';

const VIRADA = new Date(2026, 11, 31);
const ANO_NOVO = new Date(2027, 0, 1);
const FORA = new Date(2026, 6, 15);
const NATAL = new Date(2026, 11, 25);

const AllDecor = ({ now }: { now: Date }) => (
  <div>
    <NewYearSparkles now={now} />
    <NewYearBadge now={now} />
    <NewYearFireworks now={now} />
    <NewYearAvatarSparkle now={now} />
    <NewYearSparkleField now={now} />
    <NewYearSparkleField now={now} variant="card" className="-z-10" />
  </div>
);

describe('enfeites de Ano Novo (interface)', () => {
  test('na virada: franja, selo, fogos, brilho e campo decorativos', () => {
    const { container } = render(<AllDecor now={VIRADA} />);
    for (const kind of ['sparkles', 'badge', 'fireworks', 'avatar-sparkle']) {
      const el = container.querySelector(`[data-newyear-decor="${kind}"]`);
      expect(el).toBeTruthy();
      expect(el?.getAttribute('aria-hidden')).toBe('true');
      expect(el?.getAttribute('class')).toContain('pointer-events-none');
    }
    // Campo do login e campo do card, ambos atrás do conteúdo.
    const fields = container.querySelectorAll('[data-newyear-decor="field"]');
    expect(fields).toHaveLength(2);
    for (const field of fields) {
      expect(field.getAttribute('aria-hidden')).toBe('true');
      expect(field.getAttribute('class')).toContain('pointer-events-none');
    }
    expect(
      container.querySelector('[data-newyear-variant="card"]')
    ).toBeTruthy();
    // Brilhos piscando e fogos pulsando devagar.
    expect(
      container.querySelectorAll('.lumen-newyear-twinkle').length
    ).toBeGreaterThan(0);
    expect(
      container.querySelectorAll('.lumen-newyear-burst').length
    ).toBeGreaterThan(0);
    // Nenhum alvo interativo novo.
    expect(container.querySelectorAll('button, a, input')).toHaveLength(0);
  });

  test('selo mostra o ano que entra dos dois lados da virada', () => {
    const dezembro = render(<NewYearBadge now={VIRADA} />);
    expect(dezembro.container.textContent).toContain('Feliz Ano Novo');
    expect(dezembro.container.textContent).toContain('2027');
    const janeiro = render(<NewYearBadge now={ANO_NOVO} />);
    expect(janeiro.container.textContent).toContain('Feliz Ano Novo');
    expect(janeiro.container.textContent).toContain('2027');
  });

  test('fora da época: zero impacto visual', () => {
    const { container } = render(<AllDecor now={FORA} />);
    expect(container.querySelectorAll('[data-newyear-decor]')).toHaveLength(0);
    expect(container.textContent).toBe('');
  });

  test('no Natal não aparece, e o Natal segue como estava', () => {
    const { container } = render(
      <div>
        <AllDecor now={NATAL} />
        <ChristmasLights now={NATAL} />
      </div>
    );
    expect(container.querySelectorAll('[data-newyear-decor]')).toHaveLength(0);
    expect(
      container.querySelector('[data-christmas-decor="lights"]')
    ).toBeTruthy();
  });
});
