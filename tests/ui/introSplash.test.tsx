/**
 * Interface: intro/splash — animação completa só na primeira abertura
 * do dia; nas demais o app aparece direto, sem splash segurando a tela.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { IntroSplash } from '../../src/components/IntroSplash';
import { INTRO_LAST_SHOWN_KEY } from '../../src/utils/introTiming';

describe('IntroSplash (interface)', () => {
  beforeEach(() => {
    window.localStorage.removeItem(INTRO_LAST_SHOWN_KEY);
  });
  afterEach(() => {
    window.localStorage.removeItem(INTRO_LAST_SHOWN_KEY);
  });

  test('sem registro: mostra a intro completa e grava a exibição', () => {
    const before = Date.now();
    render(<IntroSplash />);

    expect(screen.getByLabelText('Carregando o Lumen')).toBeTruthy();
    const saved = Number(
      window.localStorage.getItem(INTRO_LAST_SHOWN_KEY)
    );
    expect(saved).toBeGreaterThanOrEqual(before);
    expect(saved).toBeLessThanOrEqual(Date.now());
  });

  test('já viu hoje: não renderiza splash nem renova o registro', () => {
    const earlierToday = new Date();
    earlierToday.setHours(0, 1, 0, 0);
    // Se "agora" for logo depois da meia-noite, usa o instante atual:
    // continua sendo hoje, que é o que a regra olha.
    const lastShown = Math.min(earlierToday.getTime(), Date.now());
    window.localStorage.setItem(INTRO_LAST_SHOWN_KEY, String(lastShown));

    const { container } = render(<IntroSplash />);

    expect(screen.queryByLabelText('Carregando o Lumen')).toBeNull();
    expect(container.innerHTML).toBe('');
    // Não renovar: senão a janela de 12 h adiaria a intro de amanhã.
    expect(window.localStorage.getItem(INTRO_LAST_SHOWN_KEY)).toBe(
      String(lastShown)
    );
  });

  test('viu ontem há mais de 12 horas: intro completa de novo', () => {
    const yesterday = Date.now() - 26 * 60 * 60 * 1000;
    window.localStorage.setItem(INTRO_LAST_SHOWN_KEY, String(yesterday));

    render(<IntroSplash />);

    expect(screen.getByLabelText('Carregando o Lumen')).toBeTruthy();
    expect(
      Number(window.localStorage.getItem(INTRO_LAST_SHOWN_KEY))
    ).toBeGreaterThan(yesterday);
  });
});
