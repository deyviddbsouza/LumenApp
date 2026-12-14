import { useEffect, useRef, useState } from 'react';
import {
  INTRO_FADE_OUT_MS,
  introFadeOutAt,
} from '../utils/introTiming';
import { isSessionResolved, onSessionResolved } from '../utils/sessionReady';

/**
 * Tela de intro exibida ao abrir o app, na identidade do Lumen:
 * arco âmbar em C (geometria de public/icon.svg) se desenhando, círculo
 * slate crescendo no centro, "Lumen" e a frase surgindo em seguida.
 *
 * Renderizada fora do App (main.tsx) para não remontar quando o App troca
 * entre loading/login/principal. Some com fade-out quando a animação
 * termina e a sessão inicial resolveu, com teto máximo para nunca travar
 * o uso em rede lenta (ver utils/introTiming.ts).
 */
export function IntroSplash() {
  const [leaving, setLeaving] = useState(false);
  const [done, setDone] = useState(false);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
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
  }, []);

  if (done) return null;

  return (
    <div
      role="status"
      aria-label="Carregando o Lumen"
      className={`lumen-intro fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#F7F7F4] ${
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
        <p className="lumen-intro-word font-display mt-2 text-5xl font-bold tracking-tight text-slate-950">
          Lumen
        </p>
        <p className="lumen-intro-tagline mt-3 text-base text-slate-500">
          Suas finanças em um só lugar
        </p>
      </div>
    </div>
  );
}
