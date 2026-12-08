import React, { useMemo, useState } from 'react';
import type { CashflowPoint } from '../types/lumen';
import { formatBRL, formatCompactBRL } from '../utils/formatters';

interface CashflowChartProps {
  points: CashflowPoint[];
  horizonDays: 30 | 60 | 90;
  onHorizonChange: (days: 30 | 60 | 90) => void;
}

export const CashflowChart: React.FC<CashflowChartProps> = ({
  points,
  horizonDays,
  onHorizonChange,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 240;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 34;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { minVal, maxVal, linePath, areaPath, zeroY, yTicks } = useMemo(() => {
    if (points.length === 0) {
      return {
        minVal: 0,
        maxVal: 100000,
        linePath: '',
        areaPath: '',
        zeroY: null as number | null,
        yTicks: [] as number[],
      };
    }

    const allValues = points.map((p) => p.balanceCents);
    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const span = Math.max(200000, rawMax - rawMin);
    const minV = rawMin - span * 0.12;
    const maxV = rawMax + span * 0.12;

    const xAt = (i: number) =>
      padLeft + (i / Math.max(1, points.length - 1)) * innerW;
    const yAt = (val: number) =>
      padTop + ((maxV - val) / Math.max(1, maxV - minV)) * innerH;

    const lPath = points
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.balanceCents).toFixed(1)}`
      )
      .join(' ');

    const aPath = `${lPath} L ${xAt(points.length - 1).toFixed(1)} ${(
      padTop + innerH
    ).toFixed(1)} L ${xAt(0).toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;

    const zY = minV < 0 && maxV > 0 ? yAt(0) : null;
    const ticks = [maxV, (maxV + minV) / 2, minV];

    return {
      minVal: minV,
      maxVal: maxV,
      linePath: lPath,
      areaPath: aPath,
      zeroY: zY,
      yTicks: ticks,
    };
  }, [points, innerH, innerW]);

  const activeIndex =
    hoverIdx !== null ? Math.min(points.length - 1, Math.max(0, hoverIdx)) : null;
  const activePoint = activeIndex !== null ? points[activeIndex] : null;

  const xForIndex = (i: number) =>
    padLeft + (i / Math.max(1, points.length - 1)) * innerW;
  const yForValue = (val: number) =>
    padTop + ((maxVal - val) / Math.max(1, maxVal - minVal)) * innerH;

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Projeção de Fluxo de Caixa
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Horizonte de {horizonDays} dias · Contas, faturas e recorrências
          </p>
        </div>

        <div
          className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          role="group"
          aria-label="Horizonte de projeção"
        >
          {([30, 60, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => onHorizonChange(days)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                horizonDays === days
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {days} dias
            </button>
          ))}
        </div>
      </div>

      {/* Hover telemetry readout */}
      <div className="min-h-[28px] mb-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        {activePoint ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {activePoint.label}
            </span>
            <span className="font-mono tabular-nums text-cyan-700 dark:text-cyan-400 font-medium">
              Saldo: {formatBRL(activePoint.balanceCents)}
            </span>
            {activePoint.dayEvents.length > 0 && (
              <span className="text-slate-500 dark:text-slate-400 truncate max-w-md">
                · {activePoint.dayEvents.join(' · ')}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span className="w-3 h-0.5 bg-cyan-500 inline-block" />
            <span>Saldo projetado</span>
          </div>
        )}
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-[220px] sm:h-[240px] select-none overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = ((e.clientX - rect.left) / rect.width) * width;
            const ratio = (relX - padLeft) / innerW;
            const idx = Math.round(ratio * (points.length - 1));
            setHoverIdx(Math.min(points.length - 1, Math.max(0, idx)));
          }}
        >
          <defs>
            <linearGradient id="lumenBaselineFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#06B6D4" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#06B6D4" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((val, i) => {
            const y = yForValue(val);
            return (
              <g key={i}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800/80"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px] tabular-nums"
                >
                  {formatCompactBRL(val)}
                </text>
              </g>
            );
          })}

          {zeroY !== null && (
            <line
              x1={padLeft}
              y1={zeroY}
              x2={width - padRight}
              y2={zeroY}
              className="stroke-rose-500/60"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          )}

          {points.length > 1 &&
            [
              0,
              Math.floor(points.length / 3),
              Math.floor((points.length * 2) / 3),
              points.length - 1,
            ].map((idx) => {
              const pt = points[idx];
              if (!pt) return null;
              return (
                <text
                  key={idx}
                  x={xForIndex(idx)}
                  y={height - 8}
                  textAnchor={
                    idx === 0
                      ? 'start'
                      : idx === points.length - 1
                      ? 'end'
                      : 'middle'
                  }
                  className="fill-slate-400 dark:fill-slate-500 font-mono text-[10px]"
                >
                  {pt.label}
                </text>
              );
            })}

          <path d={areaPath} fill="url(#lumenBaselineFill)" />
          <path
            d={linePath}
            fill="none"
            stroke="#06B6D4"
            strokeWidth={2}
            strokeLinejoin="round"
          />

          {points.map((pt, i) =>
            pt.dayEvents.length > 0 ? (
              <circle
                key={pt.date}
                cx={xForIndex(i)}
                cy={yForValue(pt.balanceCents)}
                r={3}
                className="fill-cyan-400 stroke-white dark:stroke-[#0D111A]"
                strokeWidth={1.5}
              />
            ) : null
          )}

          {activeIndex !== null && activePoint && (
            <g>
              <line
                x1={xForIndex(activeIndex)}
                y1={padTop}
                x2={xForIndex(activeIndex)}
                y2={padTop + innerH}
                className="stroke-slate-400/50 dark:stroke-slate-500/60"
                strokeWidth={1}
              />
              <circle
                cx={xForIndex(activeIndex)}
                cy={yForValue(activePoint.balanceCents)}
                r={4.5}
                className="fill-cyan-500 stroke-white dark:stroke-slate-950"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};
