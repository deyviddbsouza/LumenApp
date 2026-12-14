import { useEffect, useRef, useState } from 'react';

/**
 * Anima um valor (em centavos) até o alvo em ~600ms com easing suave.
 * - `enabled=false` (privacidade/reduced-motion): retorna o valor final sem animar.
 * - Mudança de `resetKey` (ex.: troca de mês) reinicia a contagem do zero.
 * - Mudança só do valor anima a partir do valor exibido anteriormente.
 */
export function useCountUp(
  targetCents: number,
  options: { enabled: boolean; resetKey?: string; durationMs?: number }
): number {
  const { enabled, resetKey, durationMs = 600 } = options;
  const [displayCents, setDisplayCents] = useState(enabled ? 0 : targetCents);
  const displayRef = useRef(displayCents);
  const lastResetKeyRef = useRef(resetKey);
  const wasEnabledRef = useRef(enabled);

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!enabled || reducedMotion || durationMs <= 0) {
      displayRef.current = targetCents;
      setDisplayCents(targetCents);
      wasEnabledRef.current = enabled;
      lastResetKeyRef.current = resetKey;
      return;
    }

    const resetChanged = lastResetKeyRef.current !== resetKey;
    const justEnabled = !wasEnabledRef.current;
    const fromCents = resetChanged || justEnabled ? 0 : displayRef.current;
    lastResetKeyRef.current = resetKey;
    wasEnabledRef.current = true;

    if (fromCents === targetCents) {
      displayRef.current = targetCents;
      setDisplayCents(targetCents);
      return;
    }

    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = Math.round(fromCents + (targetCents - fromCents) * eased);
      displayRef.current = value;
      setDisplayCents(value);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [targetCents, enabled, resetKey, durationMs]);

  return enabled ? displayCents : targetCents;
}
