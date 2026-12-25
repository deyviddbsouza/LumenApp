import React from 'react';
import { isChristmasSeason } from '../utils/christmasSeason';

/**
 * Enfeites de Natal (só 1–26 de dezembro, ver
 * utils/christmasSeason): fio de luzinhas com bolinhas, presente
 * e estrela pendurados, guirlandinha, árvore com presentes,
 * gorrinho no avatar e neve leve atrás do conteúdo. Tudo
 * decorativo: aria-hidden, pointer-events-none, sem cobrir
 * números, modal nem alvo de toque. Cores pelos tokens season-*
 * + âmbar da identidade; brilho e balanço são lentos e
 * prefers-reduced-motion desliga as animações (CSS em
 * index.css). Fora da época, nada é renderizado.
 */

const BULB_COLORS = [
  'var(--color-accent-strong)',
  'var(--color-season-pine)',
  'var(--color-season-berry)',
  'var(--color-accent)',
] as const;

// Um arco (swag) de 120 unidades: a lâmpada pende do ponto da
// curva quadrática M0,2 Q60,30 120,2. O fio é esse arco repetido
// em tamanho fixo, então a franja fica igual no celular, no
// tablet e no desktop, sem esticar nem cortar o enfeite central.
const BULB_T = [0.14, 0.32, 0.5, 0.68, 0.86];
const GARLAND_UNITS = 14;

function bulbPoint(t: number): { x: number; y: number } {
  return {
    x: 120 * t,
    y: (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * 30 + t * t * 2,
  };
}

function starPath(cx: number, cy: number, r: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
    points.push(
      `${(cx + radius * Math.cos(angle)).toFixed(1)},${(
        cy +
        radius * Math.sin(angle)
      ).toFixed(1)}`
    );
  }
  return `M${points.join(' L')} Z`;
}

/** Enfeite pendurado no meio do arco: bolinha, presente ou estrela. */
const HangingOrnament: React.FC<{ kind: number; delay: string }> = ({
  kind,
  delay,
}) => {
  const { x, y } = bulbPoint(0.5);
  return (
    <g
      className="lumen-christmas-sway"
      style={{ animationDelay: delay }}
    >
      <line
        x1={x}
        y1={y + 10}
        x2={x}
        y2={y + 17}
        stroke="var(--color-season-pine)"
        strokeOpacity="0.7"
        strokeWidth="1.4"
      />
      {kind % 4 === 1 ? (
        // Presentinho âmbar com fita de pinheiro
        <g>
          <rect
            x={x - 9}
            y={y + 19}
            width="18"
            height="15"
            rx="2"
            fill="var(--color-accent-strong)"
          />
          <rect
            x={x - 10}
            y={y + 16.5}
            width="20"
            height="4.5"
            rx="1.5"
            fill="var(--color-accent-deep)"
          />
          <rect
            x={x - 1.6}
            y={y + 16.5}
            width="3.2"
            height="17.5"
            fill="var(--color-season-pine)"
          />
        </g>
      ) : kind % 4 === 3 ? (
        // Estrela âmbar da identidade
        <path
          className="lumen-christmas-bulb"
          style={{ animationDelay: delay }}
          d={starPath(x, y + 26, 10)}
          fill="var(--color-accent)"
          stroke="var(--color-accent-strong)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      ) : (
        // Bolinha frutinha ou pinheiro, com faixa âmbar
        <g>
          <rect
            x={x - 3}
            y={y + 15.5}
            width="6"
            height="4"
            rx="1"
            fill="var(--color-accent-deep)"
          />
          <circle
            cx={x}
            cy={y + 27}
            r="9"
            fill={
              kind % 4 === 0
                ? 'var(--color-season-berry)'
                : 'var(--color-season-pine)'
            }
          />
          <path
            d={`M${x - 8.4} ${y + 24} Q${x} ${y + 29} ${x + 8.4} ${y + 24}`}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle
            cx={x - 3.4}
            cy={y + 23}
            r="2"
            fill="var(--color-season-snow)"
            opacity="0.55"
          />
        </g>
      )}
    </g>
  );
};

const GarlandUnit: React.FC<{ index: number }> = ({ index }) => (
  <svg
    className="h-full w-auto shrink-0"
    viewBox="0 0 120 54"
    aria-hidden="true"
    focusable="false"
  >
    <path
      d="M0 2 Q60 30 120 2"
      fill="none"
      stroke="var(--color-season-pine)"
      strokeOpacity="0.55"
      strokeWidth="1.6"
    />
    {BULB_T.map((t, bulb) => {
      const { x, y } = bulbPoint(t);
      const color =
        BULB_COLORS[(index * BULB_T.length + bulb) % BULB_COLORS.length];
      const delay = `${((index + bulb) % 5) * 0.45}s`;
      return (
        <g key={t}>
          <line
            x1={x}
            y1={y}
            x2={x}
            y2={y + 4}
            stroke="var(--color-season-pine)"
            strokeOpacity="0.7"
            strokeWidth="1.4"
          />
          <circle
            className="lumen-christmas-bulb"
            style={{ animationDelay: delay }}
            cx={x}
            cy={y + 8}
            r="7.5"
            fill={color}
            opacity="0.18"
          />
          <circle
            className="lumen-christmas-bulb"
            style={{ animationDelay: delay }}
            cx={x}
            cy={y + 8}
            r="3.6"
            fill={color}
          />
        </g>
      );
    })}
    <HangingOrnament kind={index} delay={`${(index % 4) * 0.7}s`} />
  </svg>
);

/**
 * Fio de luzinhas com enfeites pendurados: topo da Principal e do
 * login em fluxo; franja na TopBar e na barra inferior via
 * className de posicionamento de quem chama.
 */
export const ChristmasLights: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = '', now }) => {
  if (!isChristmasSeason(now)) return null;
  return (
    <div
      data-christmas-decor="lights"
      className={`pointer-events-none flex h-11 justify-center overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: GARLAND_UNITS }, (_, i) => (
        <GarlandUnit key={i} index={i} />
      ))}
    </div>
  );
};

/** Guirlandinha discreta para junto da saudação. */
export const ChristmasWreath: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = 'h-7 w-7', now }) => {
  if (!isChristmasSeason(now)) return null;
  // Folhas: pontinhos de pinheiro ao redor do anel; frutinhas e
  // lacinho âmbar nos pontos cardeais.
  const leaves = Array.from({ length: 12 }, (_, i) => {
    const angle = (i / 12) * Math.PI * 2;
    return {
      x: 20 + 13.5 * Math.cos(angle),
      y: 20 + 13.5 * Math.sin(angle),
      r: i % 2 === 0 ? 4.4 : 3.4,
    };
  });
  return (
    <svg
      data-christmas-decor="wreath"
      className={`pointer-events-none shrink-0 ${className}`}
      viewBox="0 0 40 40"
      aria-hidden="true"
      focusable="false"
    >
      <circle
        cx="20"
        cy="20"
        r="13.5"
        fill="none"
        stroke="var(--color-season-pine)"
        strokeOpacity="0.35"
        strokeWidth="2"
      />
      {leaves.map((leaf, i) => (
        <circle
          key={i}
          cx={leaf.x}
          cy={leaf.y}
          r={leaf.r}
          fill="var(--color-season-pine)"
          opacity={i % 2 === 0 ? 0.95 : 0.65}
        />
      ))}
      {[
        { x: 20, y: 6.5 },
        { x: 33.5, y: 20 },
        { x: 6.5, y: 20 },
      ].map((berry, i) => (
        <circle
          key={i}
          cx={berry.x}
          cy={berry.y}
          r="2.4"
          fill="var(--color-season-berry)"
        />
      ))}
      {/* Lacinho âmbar embaixo, cor da identidade */}
      <path
        d="M20 33.5 L13.5 29.5 L14.5 36.5 Z M20 33.5 L26.5 29.5 L25.5 36.5 Z"
        fill="var(--color-accent-strong)"
      />
      <circle cx="20" cy="33.5" r="2.2" fill="var(--color-accent-deep)" />
    </svg>
  );
};

/**
 * Árvore de Natal estilizada: estrela âmbar no topo, três andares
 * de pinheiro com festão e bolinhas, presentes na base. Canto do
 * card da Principal e rodapé da sidebar, sempre em fluxo.
 */
export const ChristmasTree: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = 'h-24 w-[74px]', now }) => {
  if (!isChristmasSeason(now)) return null;
  const ornaments = [
    { x: 40, y: 34, r: 2.6, fill: 'var(--color-season-berry)' },
    { x: 31, y: 47, r: 2.8, fill: 'var(--color-accent)' },
    { x: 49, y: 47, r: 2.8, fill: 'var(--color-season-berry)' },
    { x: 40, y: 56, r: 3, fill: 'var(--color-accent-strong)' },
    { x: 25, y: 66, r: 3, fill: 'var(--color-season-berry)' },
    { x: 55, y: 66, r: 3, fill: 'var(--color-accent)' },
    { x: 40, y: 74, r: 3.2, fill: 'var(--color-season-berry)' },
  ];
  return (
    <svg
      data-christmas-decor="tree"
      className={`pointer-events-none shrink-0 ${className}`}
      viewBox="0 0 80 104"
      aria-hidden="true"
      focusable="false"
    >
      {/* Estrela âmbar piscando devagar */}
      <path
        className="lumen-christmas-bulb"
        d={starPath(40, 11, 9)}
        fill="var(--color-accent)"
        stroke="var(--color-accent-strong)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Andares de pinheiro com borda ondulada */}
      <path
        d="M40 18 L54 42 Q47 46 40 42 Q33 46 26 42 Z"
        fill="var(--color-season-pine)"
      />
      <path
        d="M40 34 L61 62 Q53 67 45 62 Q40 66 35 62 Q27 67 19 62 Z"
        fill="var(--color-season-pine)"
        opacity="0.88"
      />
      <path
        d="M40 52 L67 82 Q58 88 49 82 Q40 88 31 82 Q22 88 13 82 Z"
        fill="var(--color-season-pine)"
        opacity="0.76"
      />
      {/* Festão âmbar atravessando os andares */}
      <path
        d="M29 40 Q40 47 51 40 M23 59 Q40 68 57 59 M17 79 Q40 89 63 79"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeDasharray="0.1 4.5"
      />
      {ornaments.map((ornament, i) => (
        <circle
          key={i}
          className="lumen-christmas-bulb"
          style={{ animationDelay: `${(i % 4) * 0.5}s` }}
          cx={ornament.x}
          cy={ornament.y}
          r={ornament.r}
          fill={ornament.fill}
        />
      ))}
      {/* Tronco e presentes na base */}
      <rect
        x="36.5"
        y="84"
        width="7"
        height="8"
        rx="1.5"
        fill="var(--color-accent-deep)"
      />
      <g>
        <rect
          x="12"
          y="90"
          width="17"
          height="12"
          rx="2"
          fill="var(--color-accent-strong)"
        />
        <rect x="19" y="90" width="3" height="12" fill="var(--color-season-pine)" />
        <rect
          x="51"
          y="92"
          width="15"
          height="10"
          rx="2"
          fill="var(--color-season-berry)"
        />
        <rect x="57" y="92" width="3" height="10" fill="var(--color-accent)" />
      </g>
    </svg>
  );
};

/**
 * Gorrinho de Natal para o canto do avatar: cone frutinha, barra
 * e pompom de neve. Quem chama posiciona (absolute) sobre um
 * avatar decorativo, sem cobrir a inicial.
 */
export const ChristmasSantaHat: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = 'h-6 w-8', now }) => {
  if (!isChristmasSeason(now)) return null;
  return (
    <svg
      data-christmas-decor="hat"
      className={`pointer-events-none ${className}`}
      viewBox="0 0 48 36"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M10 29 Q12 10 30 4 Q24 12 27 20 Q32 24 38 29 Z"
        fill="var(--color-season-berry)"
      />
      <rect
        x="6"
        y="27"
        width="36"
        height="7"
        rx="3.5"
        fill="var(--color-season-snow)"
      />
      <circle cx="33" cy="6" r="5" fill="var(--color-season-snow)" />
    </svg>
  );
};

const SNOWFLAKES = [
  { left: '8%', size: 5, delay: '0s', duration: '11s', opacity: 0.5 },
  { left: '18%', size: 3.5, delay: '2.4s', duration: '13s', opacity: 0.4 },
  { left: '31%', size: 4.5, delay: '5s', duration: '12s', opacity: 0.45 },
  { left: '46%', size: 3, delay: '1.2s', duration: '10s', opacity: 0.35 },
  { left: '58%', size: 5, delay: '3.6s', duration: '14s', opacity: 0.5 },
  { left: '70%', size: 3.5, delay: '6.2s', duration: '11.5s', opacity: 0.4 },
  { left: '82%', size: 4.5, delay: '0.8s', duration: '12.5s', opacity: 0.45 },
  { left: '92%', size: 3, delay: '4.4s', duration: '10.5s', opacity: 0.35 },
] as const;

/**
 * Neve bem leve atrás do conteúdo: tela cheia no login
 * (variant="login") ou dentro do card da Principal
 * (variant="card", queda curta recortada pelo card).
 */
export const ChristmasSnow: React.FC<{
  now?: Date;
  variant?: 'login' | 'card';
  className?: string;
}> = ({ now, variant = 'login', className = '' }) => {
  if (!isChristmasSeason(now)) return null;
  const flakes = variant === 'card' ? SNOWFLAKES.slice(0, 7) : SNOWFLAKES;
  return (
    <div
      data-christmas-decor="snow"
      data-christmas-variant={variant}
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {flakes.map((flake, i) => (
        <span
          key={i}
          className={`${
            variant === 'card'
              ? 'lumen-christmas-snow-card'
              : 'lumen-christmas-snow'
          } absolute top-0 rounded-full bg-season-snow`}
          style={{
            left: flake.left,
            width: `${flake.size}px`,
            height: `${flake.size}px`,
            opacity: variant === 'card' ? flake.opacity * 0.8 : flake.opacity,
            animationDelay: flake.delay,
            animationDuration: flake.duration,
          }}
        />
      ))}
    </div>
  );
};
