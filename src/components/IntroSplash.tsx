import { useEffect, useRef, useState } from 'react';
import {
  INTRO_FADE_OUT_MS,
  INTRO_LAST_SHOWN_KEY,
  introFadeOutAt,
  parseIntroLastShownAt,
  shouldShowFullIntro,
} from '../utils/introTiming';
import { isSessionResolved, onSessionResolved } from '../utils/sessionReady';

/**
 * Decide, já na primeira renderização (sem piscar a intro), se a animação
 * completa roda nesta abertura: só na primeira do dia / recém-instalado.
 * Sem acesso ao localStorage, mostra a completa (comportamento antigo).
 */
function decideFullIntro(): boolean {
  try {
    const lastShownAt = parseIntroLastShownAt(
      window.localStorage.getItem(INTRO_LAST_SHOWN_KEY)
    );
    return shouldShowFullIntro(lastShownAt, Date.now());
  } catch {
    return true;
  }
}

/**
 * Tela de intro exibida ao abrir o app, na identidade do Lumen:
 * arco âmbar em C (geometria de public/icon.svg) se desenhando, círculo
 * slate crescendo no centro, "Lumen" e a frase surgindo em seguida.
 *
 * A animação completa roda só na primeira abertura do dia; nas demais
 * aberturas não renderiza nada e o app aparece direto (o loading próprio
 * do App cobre a restauração da sessão, se ainda estiver resolvendo).
 *
 * Renderizada fora do App (main.tsx) para não remontar quando o App troca
 * entre loading/login/principal. Some com fade-out quando a animação
 * termina e a sessão inicial resolveu, com teto máximo para nunca travar
 * o uso em rede lenta (ver utils/introTiming.ts).
 */
export function IntroSplash() {
  const [fullIntro] = useState(decideFullIntro);
  const [leaving, setLeaving] = useState(false);
  const [done, setDone] = useState(false);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    if (!fullIntro) return;
    // Registra a exibição completa. Ao pular, o registro NÃO é renovado:
    // senão a janela de 12 h empurraria a primeira abertura do dia
    // seguinte para depois do meio-dia.
    try {
      window.localStorage.setItem(
        INTRO_LAST_SHOWN_KEY,
        String(startedAtRef.current)
      );
    } catch {
      // Sem persistência, a intro completa volta na próxima abertura.
    }
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    let fadeTimer: number | undefined;
    let removeTimer: number | undefined;
    let scheduledFor: number | null = null;

    const beginFadeOut = () => {
      setLeaving(true);
      removeTimer = window.setTimeout(() => setDone(true), INTRO_FADE_OUT_MS);
    };

    const schedule = (readyAt: number | null) => {
      const fadeAt = introFadeOutAt({
        startedAt: startedAtRef.current,
        readyAt,
        reducedMotion,
      });
      if (scheduledFor !== null && fadeAt >= scheduledFor) return;
      scheduledFor = fadeAt;
      window.clearTimeout(fadeTimer);
      fadeTimer = window.setTimeout(
        beginFadeOut,
        Math.max(0, fadeAt - Date.now())
      );
    };

    // Teto máximo mesmo se a sessão nunca resolver (rede lenta/offline).
    schedule(isSessionResolved() ? startedAtRef.current : null);
    const unsubscribe = onSessionResolved(() => schedule(Date.now()));

    return () => {
      unsubscribe();
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
    };
  }, [fullIntro]);

  // Abertura repetida no dia: sem splash, o app aparece direto.
  if (!fullIntro || done) return null;

  return (
    <div
      role="status"
      aria-label="Carregando o Lumen"
      className={`lumen-intro fixed inset-0 z-[100] flex flex-col items-center justify-center bg-surface pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${
        leaving ? 'lumen-intro-leaving pointer-events-none' : ''
      }`}
    >
      <div aria-hidden="true" className="flex flex-col items-center">
        {/* Geometria idêntica à de public/icon.svg (viewBox 512). */}
        <svg
          viewBox="0 0 512 512"
          className="h-36 w-36 sm:h-44 sm:w-44"
          fill="none"
        >
          <circle
            className="lumen-intro-arc"
            cx="256"
            cy="256"
            r="148"
            stroke="#F59E0B"
            strokeWidth="26"
            strokeLinecap="round"
            strokeDasharray="700 930"
            transform="rotate(-25 256 256)"
          />
          <circle
            className="lumen-intro-dot"
            cx="256"
            cy="256"
            r="66"
            fill="#0F172A"
          />
        </svg>
        <p className="lumen-intro-word font-display mt-2 text-5xl font-bold tracking-tight text-ink-max">
          Lumen
        </p>
        <p className="lumen-intro-tagline mt-3 text-base text-ink-muted-soft">
          Suas finanças em um só lugar
        </p>
      </div>
    </div>
  );
}
