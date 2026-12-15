import React, { useMemo, useState } from 'react';
import type { CashflowPoint } from '../types/lumen';
import { formatBRL, formatCompactBRL } from '../utils/formatters';

interface CashflowChartProps {
  points: CashflowPoint[];
  horizonDays: 30 | 60 | 90;
  onHorizonChange: (days: 30 | 60 | 90) => void;
  privacyHidden?: boolean;
}

export const CashflowChart: React.FC<CashflowChartProps> = ({
  points,
  horizonDays,
  onHorizonChange,
  privacyHidden = false,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 760;
  const height = 240;
  const padLeft = 78;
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

  // Resumo e amostragem semanal para leitor de tela (o SVG é decorativo).
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const minPoint = points.reduce<CashflowPoint | undefined>(
    (acc, p) => (!acc || p.balanceCents < acc.balanceCents ? p : acc),
    undefined
  );
  const maxPoint = points.reduce<CashflowPoint | undefined>(
    (acc, p) => (!acc || p.balanceCents > acc.balanceCents ? p : acc),
    undefined
  );
  const chartSummary =
    firstPoint && lastPoint && minPoint && maxPoint
      ? privacyHidden
        ? `Gráfico de projeção de fluxo de caixa para ${horizonDays} dias, de ${firstPoint.label} a ${lastPoint.label}. Valores ocultos.`
        : `Gráfico de projeção de fluxo de caixa para ${horizonDays} dias: saldo de ${formatBRL(firstPoint.balanceCents)} em ${firstPoint.label}, ${formatBRL(lastPoint.balanceCents)} em ${lastPoint.label}, mínimo de ${formatBRL(minPoint.balanceCents)} em ${minPoint.label} e máximo de ${formatBRL(maxPoint.balanceCents)} em ${maxPoint.label}.`
      : `Gráfico de projeção de fluxo de caixa para ${horizonDays} dias, sem dados.`;
  const sampledPoints = points.filter((p, i) => {
    if (i === 0 || i === points.length - 1 || i % 7 === 0) return true;
    return p === minPoint || p === maxPoint;
  });

  const updateIndexFromClientX = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * width;
    const ratio = (relX - padLeft) / innerW;
    const idx = Math.round(ratio * (points.length - 1));
    setHoverIdx(Math.min(points.length - 1, Math.max(0, idx)));
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-3 sm:mb-4">
        <div>
          <h2 className="font-display text-base font-semibold text-[#0F172A]">
            Projeção de Fluxo de Caixa
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Horizonte de {horizonDays} dias · Contas, faturas e recorrências
          </p>
        </div>

        <div
          className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] w-full sm:w-auto"
          role="group"
          aria-label="Horizonte de projeção"
        >
          {([30, 60, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => onHorizonChange(days)}
              aria-pressed={horizonDays === days}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                horizonDays === days
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {days} dias
            </button>
          ))}
        </div>
      </div>

      {/* Hover / touch readout */}
      <div className="min-h-[28px] mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        {activePoint ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-semibold text-[#0F172A]">
              {activePoint.label}
            </span>
            <span className="text-[#0F172A] font-semibold">
              Saldo:{' '}
              <span className="font-numbers">
                {privacyHidden ? '••••••' : formatBRL(activePoint.balanceCents)}
              </span>
            </span>
            {activePoint.dayEvents.length > 0 && (
              <span className="text-[#64748B] truncate max-w-[260px] sm:max-w-md">
                · {activePoint.dayEvents.join(' · ')}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2 text-[#64748B]">
            <span className="w-3 h-0.5 bg-[#0F172A] inline-block shrink-0" />
            <span>
              Saldo projetado{' '}
              <span className="hidden sm:inline">(passe o cursor para detalhar)</span>
              <span className="sm:hidden">(toque no gráfico para detalhar)</span>
            </span>
          </div>
        )}
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={chartSummary}
          className="w-full h-[185px] sm:h-[225px] lg:h-[240px] select-none overflow-visible touch-pan-y"
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) =>
            updateIndexFromClientX(e.clientX, e.currentTarget.getBoundingClientRect())
          }
          onTouchStart={(e) => {
            if (e.touches[0]) {
              updateIndexFromClientX(
                e.touches[0].clientX,
                e.currentTarget.getBoundingClientRect()
              );
            }
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) {
              updateIndexFromClientX(
                e.touches[0].clientX,
                e.currentTarget.getBoundingClientRect()
              );
            }
          }}
        >
          <defs>
            <linearGradient id="lumenBaselineFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0F172A" stopOpacity="0.25" />
              <stop offset="100%" stopColor="#0F172A" stopOpacity="0.02" />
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
                  stroke="#F1F5F9"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-[#475569] font-numbers text-xs tabular-nums"
                >
                  {privacyHidden ? '•••' : formatCompactBRL(val)}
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
                  className="fill-[#475569] font-numbers text-xs"
                >
                  {pt.label}
                </text>
              );
            })}

          <path d={areaPath} fill="url(#lumenBaselineFill)" />
          <path
            d={linePath}
            fill="none"
            stroke="#0F172A"
            strokeWidth={2.25}
            strokeLinejoin="round"
          />

          {points.map((pt, i) =>
            pt.dayEvents.length > 0 ? (
              <circle
                key={pt.date}
                cx={xForIndex(i)}
                cy={yForValue(pt.balanceCents)}
                r={3.2}
                fill="#B45309"
                stroke="#FFFFFF"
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
                stroke="#64748B"
                strokeWidth={1}
              />
              <circle
                cx={xForIndex(activeIndex)}
                cy={yForValue(activePoint.balanceCents)}
                r={5}
                fill="#0F172A"
                stroke="#FFFFFF"
                strokeWidth={2}
              />
            </g>
          )}
        </svg>
      </div>

      {/* Dados do gráfico para leitor de tela (amostragem semanal + extremos) */}
      {points.length > 0 && (
        <table className="sr-only">
          <caption>
            Saldo projetado nos próximos {horizonDays} dias
            {privacyHidden ? ' (valores ocultos)' : ''}
          </caption>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Saldo projetado</th>
              <th scope="col">Eventos do dia</th>
            </tr>
          </thead>
          <tbody>
            {sampledPoints.map((pt) => (
              <tr key={pt.date}>
                <th scope="row">{pt.label}</th>
                <td>{privacyHidden ? 'Valor oculto' : formatBRL(pt.balanceCents)}</td>
                <td>{pt.dayEvents.length > 0 ? pt.dayEvents.join('; ') : 'Sem eventos'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};
