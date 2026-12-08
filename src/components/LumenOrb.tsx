import React, { useEffect, useRef } from 'react';
import { formatCompactBRL } from '../utils/formatters';

interface LumenOrbProps {
  healthRatio: number; // 0 to 1
  liquidBalanceCents: number;
  runwayMonths: number;
}

export const LumenOrb: React.FC<LumenOrbProps> = ({
  healthRatio,
  liquidBalanceCents,
  runwayMonths,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = 0;
    let startTime = performance.now();

    const getPalette = () => {
      if (healthRatio >= 0.72) {
        return {
          primary: '34, 211, 238', // Cyan 400
          secondary: '16, 185, 129', // Emerald 500
          ring: '56, 189, 248',
        };
      }
      if (healthRatio >= 0.45) {
        return {
          primary: '245, 158, 11', // Amber 500
          secondary: '34, 211, 238',
          ring: '251, 191, 36',
        };
      }
      return {
        primary: '239, 68, 68', // Red 500
        secondary: '245, 158, 11',
        ring: '248, 113, 113',
      };
    };

    const drawFrame = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 260;
      if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const elapsed = prefersReducedMotion ? 0 : (now - startTime) * 0.001;
      const cx = size / 2 + (pointerRef.current.active ? pointerRef.current.x * 6 : 0);
      const cy = size / 2 + (pointerRef.current.active ? pointerRef.current.y * 6 : 0);
      const palette = getPalette();

      // 1. Subtle outer precision dial ticks
      const tickCount = 72;
      const outerRadius = 114;
      for (let i = 0; i < tickCount; i++) {
        const angle = (i / tickCount) * Math.PI * 2 + elapsed * 0.04;
        const isMajor = i % 6 === 0;
        const inner = isMajor ? outerRadius - 7 : outerRadius - 3.5;
        const x1 = size / 2 + Math.cos(angle) * inner;
        const y1 = size / 2 + Math.sin(angle) * inner;
        const x2 = size / 2 + Math.cos(angle) * outerRadius;
        const y2 = size / 2 + Math.sin(angle) * outerRadius;

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = isMajor
          ? `rgba(${palette.primary}, 0.55)`
          : 'rgba(148, 163, 184, 0.22)';
        ctx.lineWidth = isMajor ? 1.5 : 1;
        ctx.stroke();
      }

      // 2. Ambient core field glow
      const ambientGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 102);
      ambientGrad.addColorStop(0, `rgba(${palette.primary}, 0.34)`);
      ambientGrad.addColorStop(0.45, `rgba(${palette.secondary}, 0.14)`);
      ambientGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ambientGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, 102, 0, Math.PI * 2);
      ctx.fill();

      // 3. Harmonic concentric orbital rings
      const rings = [
        { r: 88, speed: 0.22, dash: [18, 10, 4, 10], width: 1.25, alpha: 0.55 },
        { r: 74, speed: -0.34, dash: [32, 16], width: 1.5, alpha: 0.7 },
        { r: 60, speed: 0.48, dash: [6, 8], width: 1, alpha: 0.45 },
      ];

      rings.forEach((ring, idx) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(elapsed * ring.speed + idx * 0.7);
        ctx.beginPath();
        ctx.setLineDash(ring.dash);
        ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(${palette.ring}, ${ring.alpha})`;
        ctx.lineWidth = ring.width;
        ctx.stroke();
        ctx.restore();
      });

      // 4. Organic harmonic waveform contour (Lumen Core signature)
      const wavePoints = 96;
      const baseRadius = 46;
      const amp = 2.5;
      ctx.beginPath();
      for (let i = 0; i <= wavePoints; i++) {
        const theta = (i / wavePoints) * Math.PI * 2;
        const harmonic =
          Math.sin(theta * 3 + elapsed * 1.4) * amp +
          Math.cos(theta * 5 - elapsed * 1.1) * (amp * 0.55);
        const r = baseRadius + harmonic;
        const px = cx + Math.cos(theta) * r;
        const py = cy + Math.sin(theta) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const coreGrad = ctx.createRadialGradient(
        cx - 10,
        cy - 12,
        4,
        cx,
        cy,
        baseRadius + 10
      );
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
      coreGrad.addColorStop(0.28, `rgba(${palette.primary}, 0.78)`);
      coreGrad.addColorStop(0.75, `rgba(${palette.secondary}, 0.35)`);
      coreGrad.addColorStop(1, `rgba(${palette.primary}, 0.08)`);

      ctx.fillStyle = coreGrad;
      ctx.fill();
      ctx.strokeStyle = `rgba(${palette.primary}, 0.85)`;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      if (!prefersReducedMotion) {
        animId = requestAnimationFrame(drawFrame);
      }
    };

    animId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(animId);
  }, [healthRatio]);

  const statusLabel =
    healthRatio >= 0.72
      ? 'Equilíbrio sólido'
      : healthRatio >= 0.45
      ? 'Atenção moderada'
      : 'Pressão no caixa';

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      <div
        className="relative w-[260px] h-[260px] flex items-center justify-center"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          const y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          pointerRef.current = { x, y, active: true };
        }}
        onMouseLeave={() => {
          pointerRef.current = { x: 0, y: 0, active: false };
        }}
      >
        <canvas
          ref={canvasRef}
          className="w-[260px] h-[260px] block"
          aria-label={`Núcleo Lumen: ${statusLabel}, autonomia de ${runwayMonths.toFixed(1)} meses`}
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[11px] font-medium tracking-wide text-slate-900 dark:text-slate-950/90 bg-white/75 dark:bg-white/85 px-2 py-0.5 rounded">
            {runwayMonths.toFixed(1)} meses
          </span>
        </div>
      </div>

      <div className="mt-3 text-center">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          Núcleo Lumen · {statusLabel}
        </p>
        <p className="mt-0.5 font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-slate-100">
          {formatCompactBRL(liquidBalanceCents)}{' '}
          <span className="text-xs font-normal font-sans text-slate-500 dark:text-slate-400">
            líquidos
          </span>
        </p>
      </div>
    </div>
  );
};
