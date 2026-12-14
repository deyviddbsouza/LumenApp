/**
 * Tempos da tela de intro (splash) exibida ao abrir o app.
 *
 * A intro cobre o carregamento inicial da sessão/dados sem atrasar o uso:
 * - fica visível por um tempo mínimo, para a animação não piscar quando a
 *   sessão resolve instantaneamente;
 * - some assim que a animação termina E a sessão inicial resolveu;
 * - tem um teto máximo: se a rede demorar, ela sai e o app mostra o
 *   loading normal.
 */
export const INTRO_MIN_MS = 1250;
export const INTRO_MAX_MS = 2500;
export const INTRO_REDUCED_MOTION_MIN_MS = 400;
export const INTRO_FADE_OUT_MS = 350;

export interface IntroTimingInput {
  /** Momento (performance.now/Date.now) em que a intro apareceu. */
  startedAt: number;
  /** Momento em que a sessão inicial resolveu, ou null se ainda não. */
  readyAt: number | null;
  reducedMotion?: boolean;
}

/**
 * Momento em que a intro deve começar o fade-out.
 * Sem sessão resolvida, agenda o teto máximo; com sessão resolvida,
 * respeita o mínimo (animação completa) sem passar do teto.
 */
export function introFadeOutAt({
  startedAt,
  readyAt,
  reducedMotion = false,
}: IntroTimingInput): number {
  const minMs = reducedMotion ? INTRO_REDUCED_MOTION_MIN_MS : INTRO_MIN_MS;
  const earliest = startedAt + minMs;
  const latest = startedAt + INTRO_MAX_MS;
  if (readyAt === null) return latest;
  return Math.min(Math.max(earliest, readyAt), latest);
}
