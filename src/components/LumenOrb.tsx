import React, { useEffect, useRef } from 'react';
import { formatCompactBRL } from '../utils/formatters';

interface LumenOrbProps {
  healthRatio: number; // 0 to 1
  liquidBalanceCents: number;
  runwayMonths: number;
  privacyHidden?: boolean;
}

export const LumenOrb: React.FC<LumenOrbProps> = ({
  healthRatio,
  liquidBalanceCents,
  runwayMonths,
  privacyHidden = false,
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
    const startTime = performance.now();

    const getPalette = () => {
      if (healthRatio >= 0.72) {
        return {
          primary: '92, 46, 20', // Strong Bank Brown (#5C2E14)
          secondary: '180, 118, 52', // Warm Bronze / Gold
          ring: '138, 72, 28',
        };
      }
      if (healthRatio >= 0.45) {
        return {
          primary: '140, 74, 31', // Medium Mahogany
          secondary: '217, 119, 6', // Warm Amber
          ring: '180, 100, 40',
        };
      }
      return {
        primary: '190, 18, 60', // Alert Crimson
        secondary: '140, 74, 31',
        ring: '225, 29, 72',
      };
    };

    const drawFrame = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 250;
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

      const tickCount = 72;
      const outerRadius = 110;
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
          : 'rgba(130, 96, 72, 0.22)';
        ctx.lineWidth = isMajor ? 1.5 : 1;
        ctx.stroke();
      }

      const ambientGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 98);
      ambientGrad.addColorStop(0, `rgba(${palette.primary}, 0.28)`);
      ambientGrad.addColorStop(0.45, `rgba(${palette.secondary}, 0.16)`);
      ambientGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ambientGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, 98, 0, Math.PI * 2);
      ctx.fill();

      const rings = [
        { r: 84, speed: 0.22, dash: [18, 10, 4, 10], width: 1.25, alpha: 0.55 },
        { r: 70, speed: -0.34, dash: [32, 16], width: 1.5, alpha: 0.7 },
        { r: 56, speed: 0.48, dash: [6, 8], width: 1, alpha: 0.45 },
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

      const wavePoints = 96;
      const baseRadius = 44;
      const amp = 2.4;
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
      coreGrad.addColorStop(0, 'rgba(255, 252, 247, 0.94)');
      coreGrad.addColorStop(0.28, `rgba(${palette.primary}, 0.82)`);
      coreGrad.addColorStop(0.75, `rgba(${palette.secondary}, 0.35)`);
      coreGrad.addColorStop(1, `rgba(${palette.primary}, 0.1)`);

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
        className="relative w-[200px] h-[200px] sm:w-[240px] sm:h-[240px] flex items-center justify-center"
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
          className="w-full h-full block"
          aria-label={`Núcleo Lumen: ${statusLabel}, autonomia de ${runwayMonths.toFixed(1)} meses`}
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[11px] font-semibold tracking-wide text-[#3E1E0C] bg-white/85 px-2.5 py-0.5 rounded shadow-2xs">
            {runwayMonths.toFixed(1)} meses
          </span>
        </div>
      </div>

      <div className="mt-2 text-center">
        <p className="text-xs font-medium text-[#7A5E4B]">
          Núcleo Lumen · {statusLabel}
        </p>
        <p className="mt-0.5 font-mono tabular-nums text-lg font-bold text-[#2B170C]">
          {privacyHidden ? '••••••' : formatCompactBRL(liquidBalanceCents)}{' '}
          <span className="text-xs font-normal font-sans text-[#7A5E4B]">
            líquidos
          </span>
        </p>
      </div>
    </div>
  );
};
