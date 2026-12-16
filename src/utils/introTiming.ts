/**
 * Tempos da tela de intro (splash) exibida ao abrir o app.
 *
 * A animação completa roda só na primeira abertura do dia (ver
 * shouldShowFullIntro): quem abre o app várias vezes para conferir o
 * saldo não paga 1,25 s de espera a cada abertura. Nas demais, o app
 * aparece direto, sem splash.
 *
 * Quando exibida, a intro cobre o carregamento inicial da sessão/dados
 * sem atrasar o uso:
 * - fica visível por um tempo mínimo, para a animação não piscar quando a
 *   sessão resolve instantaneamente;
 * - some assim que a animação termina E a sessão inicial resolveu;
 * - tem um teto máximo: se a rede demorar, ela sai e o app mostra o
 *   loading normal.
 */
export const INTRO_MIN_MS = 1250;
export const INTRO_MAX_MS = 2500;
export const INTRO_REDUCED_MOTION_MIN_MS = 400;
export const INTRO_FADE_OUT_MS = 250;

/** Chave do localStorage com o timestamp da última intro completa. */
export const INTRO_LAST_SHOWN_KEY = 'lumen-intro-last';
/** Janela em que a intro completa não se repete, mesmo virando o dia. */
export const INTRO_REPEAT_WINDOW_MS = 12 * 60 * 60 * 1000;

/** Lê o registro salvo; qualquer valor inválido conta como "nunca viu". */
export function parseIntroLastShownAt(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/**
 * A animação completa deve rodar nesta abertura?
 *
 * Regra (a mais generosa para quem usa): pula se a última intro completa
 * foi no mesmo dia local OU há menos de 12 horas; roda na primeira
 * abertura do dia — e sempre que não há registro válido (recém-instalado
 * ou registro corrompido/no futuro, que é sobrescrito ao exibir).
 * Exemplos: viu às 10h e abre às 23h do mesmo dia (13 h depois) → pula;
 * viu ontem às 23h e abre hoje às 10h (11 h) → pula; viu ontem às 20h e
 * abre hoje às 9h (13 h, outro dia) → animação completa.
 */
export function shouldShowFullIntro(
  lastShownAt: number | null,
  now: number
): boolean {
  if (lastShownAt === null || !Number.isFinite(lastShownAt)) return true;
  if (lastShownAt > now) return true;
  const last = new Date(lastShownAt);
  const current = new Date(now);
  const sameLocalDay =
    last.getFullYear() === current.getFullYear() &&
    last.getMonth() === current.getMonth() &&
    last.getDate() === current.getDate();
  if (sameLocalDay) return false;
  return now - lastShownAt >= INTRO_REPEAT_WINDOW_MS;
}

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
