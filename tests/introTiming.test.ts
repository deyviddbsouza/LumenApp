import { describe, expect, test } from 'bun:test';
import {
  INTRO_MAX_MS,
  INTRO_MIN_MS,
  INTRO_REDUCED_MOTION_MIN_MS,
  introFadeOutAt,
  parseIntroLastShownAt,
  shouldShowFullIntro,
} from '../src/utils/introTiming';

describe('introFadeOutAt', () => {
  const startedAt = 10_000;

  test('sessão instantânea ainda completa a animação mínima', () => {
    expect(introFadeOutAt({ startedAt, readyAt: startedAt })).toBe(
      startedAt + INTRO_MIN_MS
    );
    expect(introFadeOutAt({ startedAt, readyAt: startedAt + 300 })).toBe(
      startedAt + INTRO_MIN_MS
    );
  });

  test('some assim que a sessão resolve depois do mínimo', () => {
    expect(introFadeOutAt({ startedAt, readyAt: startedAt + 1800 })).toBe(
      startedAt + 1800
    );
  });

  test('rede lenta não passa do teto máximo', () => {
    expect(introFadeOutAt({ startedAt, readyAt: null })).toBe(
      startedAt + INTRO_MAX_MS
    );
    expect(introFadeOutAt({ startedAt, readyAt: startedAt + 9000 })).toBe(
      startedAt + INTRO_MAX_MS
    );
  });

  test('reduced motion usa mínimo curto, mas mantém o teto', () => {
    expect(
      introFadeOutAt({ startedAt, readyAt: startedAt, reducedMotion: true })
    ).toBe(startedAt + INTRO_REDUCED_MOTION_MIN_MS);
    expect(
      introFadeOutAt({ startedAt, readyAt: null, reducedMotion: true })
    ).toBe(startedAt + INTRO_MAX_MS);
  });
});

describe('shouldShowFullIntro (só na primeira abertura do dia)', () => {
  // Horários locais, para o teste valer em qualquer fuso.
  const at = (day: number, hour: number, minute = 0) =>
    new Date(2026, 11, day, hour, minute).getTime();

  test('sem registro (recém-instalado) mostra a animação completa', () => {
    expect(shouldShowFullIntro(null, at(15, 9))).toBe(true);
  });

  test('já viu hoje: pula, mesmo passadas mais de 12 horas', () => {
    // Viu às 10h, reabre às 23h do mesmo dia (13 h depois): mesmo dia
    // local manda, a pessoa não paga a espera de novo.
    expect(shouldShowFullIntro(at(15, 10), at(15, 23))).toBe(false);
    expect(shouldShowFullIntro(at(15, 9), at(15, 9, 5))).toBe(false);
  });

  test('viu ontem há menos de 12 horas: pula mesmo virando o dia', () => {
    // Ontem 23h → hoje 10h = 11 h: ainda é "a mesma jornada".
    expect(shouldShowFullIntro(at(14, 23), at(15, 10))).toBe(false);
  });

  test('primeira abertura do dia (ontem, 12 h ou mais): completa', () => {
    // Ontem 20h → hoje 9h = 13 h, outro dia.
    expect(shouldShowFullIntro(at(14, 20), at(15, 9))).toBe(true);
    // Exatamente 12 h, outro dia: completa.
    expect(shouldShowFullIntro(at(14, 21), at(15, 9))).toBe(true);
    // Vários dias sem abrir: completa.
    expect(shouldShowFullIntro(at(10, 9), at(15, 9))).toBe(true);
  });

  test('registro inválido ou no futuro não trava a intro para sempre', () => {
    expect(shouldShowFullIntro(Number.NaN, at(15, 9))).toBe(true);
    expect(shouldShowFullIntro(at(20, 9), at(15, 9))).toBe(true);
  });
});

describe('parseIntroLastShownAt', () => {
  test('aceita timestamp salvo e rejeita lixo como "nunca viu"', () => {
    expect(parseIntroLastShownAt('1765800000000')).toBe(1765800000000);
    expect(parseIntroLastShownAt(null)).toBeNull();
    expect(parseIntroLastShownAt('')).toBeNull();
    expect(parseIntroLastShownAt('ontem')).toBeNull();
    expect(parseIntroLastShownAt('0')).toBeNull();
    expect(parseIntroLastShownAt('-5')).toBeNull();
  });
});
