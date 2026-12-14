import { describe, expect, test } from 'bun:test';
import {
  INTRO_MAX_MS,
  INTRO_MIN_MS,
  INTRO_REDUCED_MOTION_MIN_MS,
  introFadeOutAt,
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
