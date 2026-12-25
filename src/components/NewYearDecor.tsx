import React from 'react';
import {
  isNewYearSeason,
  newYearCelebrationYear,
} from '../utils/newYearSeason';

/**
 * Enfeites de Ano Novo (só 27/dez–2/jan, ver
 * utils/newYearSeason): franja de brilhos e estrelinhas, fogos
 * âmbar, selo "Feliz Ano Novo" com o ano que entra, brilho no
 * avatar e campo de brilhos atrás do conteúdo. Tudo decorativo:
 * aria-hidden, pointer-events-none, sem cobrir números, modal
 * nem alvo de toque. Âmbar da identidade manda, com slate dos
 * tokens ink e só um toque dos tokens season-* do Natal; brilho
 * e pulso são lentos e prefers-reduced-motion desliga as
 * animações (CSS em index.css). Sem neve — neve é do Natal.
 * Fora da época, nada é renderizado.
 */

const SPARKLE_COLORS = [
  'var(--color-accent-strong)',
  'var(--color-accent)',
  'var(--color-accent-deep)',
  'var(--color-accent)',
] as const;

const SPARKLE_UNITS = 14;

/** Estrelinha de quatro pontas (brilho), centrada em cx,cy. */
function sparklePath(cx: number, cy: number, r: number): string {
  const waist = r * 0.22;
  return [
    `M${cx} ${cy - r}`,
    `Q${cx + waist} ${cy - waist} ${cx + r} ${cy}`,
    `Q${cx + waist} ${cy + waist} ${cx} ${cy + r}`,
    `Q${cx - waist} ${cy + waist} ${cx - r} ${cy}`,
    `Q${cx - waist} ${cy - waist} ${cx} ${cy - r}`,
    'Z',
  ].join(' ');
}

const Sparkle: React.FC<{
  cx: number;
  cy: number;
  r: number;
  fill: string;
  delay: string;
}> = ({ cx, cy, r, fill, delay }) => (
  <path
    className="lumen-newyear-twinkle"
    style={{ animationDelay: delay }}
    d={sparklePath(cx, cy, r)}
    fill={fill}
  />
);

/**
 * Um trecho da franja: brilhos em alturas alternadas ligados por
 * pontinhos, com um mini-fogo no centro. Repetido em tamanho
 * fixo, igual no celular, no tablet e no desktop.
 */
const SparkleUnit: React.FC<{ index: number }> = ({ index }) => {
  const color = (offset: number): string =>
    SPARKLE_COLORS[(index + offset) % SPARKLE_COLORS.length] ??
    SPARKLE_COLORS[0];
  const delay = (offset: number) => `${((index + offset) % 5) * 0.55}s`;
  return (
    <svg
      className="h-full w-auto shrink-0"
      viewBox="0 0 120 54"
      aria-hidden="true"
      focusable="false"
    >
      {/* Pontinhos slate ligando os brilhos, como confete parado */}
      {[8, 30, 52, 74, 96, 114].map((x, i) => (
        <circle
          key={x}
          cx={x}
          cy={i % 2 === 0 ? 12 : 20}
          r="1.8"
          fill="var(--color-ink-faint)"
          opacity="0.45"
        />
      ))}
      <Sparkle cx={18} cy={26} r={8} fill={color(0)} delay={delay(0)} />
      <Sparkle cx={42} cy={14} r={5.5} fill={color(1)} delay={delay(1)} />
      {/* Mini-fogo central: raios curtos com pontinha */}
      <g
        className="lumen-newyear-burst"
        style={{ animationDelay: delay(2) }}
      >
        {Array.from({ length: 8 }, (_, ray) => {
          const angle = (ray / 8) * Math.PI * 2;
          const inner = 5;
          const outer = ray % 2 === 0 ? 15 : 11;
          return (
            <g key={ray}>
              <line
                x1={64 + inner * Math.cos(angle)}
                y1={30 + inner * Math.sin(angle)}
                x2={64 + outer * Math.cos(angle)}
                y2={30 + outer * Math.sin(angle)}
                stroke={color(2)}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <circle
                cx={64 + (outer + 3.5) * Math.cos(angle)}
                cy={30 + (outer + 3.5) * Math.sin(angle)}
                r="1.9"
                fill={
                  ray === 1
                    ? 'var(--color-season-pine)'
                    : ray === 5
                      ? 'var(--color-season-berry)'
                      : color(3)
                }
              />
            </g>
          );
        })}
        <circle cx="64" cy="30" r="2.6" fill={color(0)} />
      </g>
      <Sparkle cx={92} cy={16} r={6.5} fill={color(1)} delay={delay(3)} />
      <Sparkle cx={108} cy={34} r={5} fill={color(2)} delay={delay(4)} />
    </svg>
  );
};

/**
 * Franja de brilhos e mini-fogos: topo da Principal e do login
 * em fluxo; franja na TopBar e na barra inferior via className
 * de posicionamento de quem chama (mesmos lugares do Natal).
 */
export const NewYearSparkles: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = '', now }) => {
  if (!isNewYearSeason(now)) return null;
  return (
    <div
      data-newyear-decor="sparkles"
      className={`pointer-events-none flex h-11 justify-center overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: SPARKLE_UNITS }, (_, i) => (
        <SparkleUnit key={i} index={i} />
      ))}
    </div>
  );
};

/**
 * Selo "Feliz Ano Novo · ano" para junto da saudação. O ano é o
 * que entra: 27–31/dez/2026 e 1–2/jan/2027 mostram 2027.
 * Decorativo (aria-hidden): a saudação continua sendo o texto.
 */
export const NewYearBadge: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = '', now }) => {
  if (!isNewYearSeason(now)) return null;
  return (
    <span
      data-newyear-decor="badge"
      className={`pointer-events-none inline-flex items-center gap-1.5 rounded-full border border-accent-border-soft bg-accent-tint px-2.5 py-1 text-xs font-bold text-accent-text ${className}`}
      aria-hidden="true"
    >
      <svg
        className="h-3.5 w-3.5 shrink-0"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path
          className="lumen-newyear-twinkle"
          d={sparklePath(12, 12, 10)}
          fill="var(--color-accent-strong)"
        />
      </svg>
      <span className="break-words">Feliz Ano Novo</span>
      <span className="font-numbers">{newYearCelebrationYear(now)}</span>
    </span>
  );
};

/**
 * Fogos de artifício âmbar: explosão principal com raios e
 * pontinhas, brilhos satélites ao redor. Canto do card da
 * Principal, rodapé da sidebar e cantos do login, sempre em
 * fluxo ou atrás do conteúdo — nunca sobre números ou toque.
 */
export const NewYearFireworks: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = 'h-24 w-24', now }) => {
  if (!isNewYearSeason(now)) return null;
  const cx = 48;
  const cy = 46;
  return (
    <svg
      data-newyear-decor="fireworks"
      className={`pointer-events-none shrink-0 ${className}`}
      viewBox="0 0 96 96"
      aria-hidden="true"
      focusable="false"
    >
      <g className="lumen-newyear-burst">
        {Array.from({ length: 12 }, (_, ray) => {
          const angle = (ray / 12) * Math.PI * 2 - Math.PI / 2;
          const inner = 9;
          const outer = ray % 2 === 0 ? 32 : 24;
          const color =
            SPARKLE_COLORS[ray % SPARKLE_COLORS.length] ??
            SPARKLE_COLORS[0];
          return (
            <g key={ray}>
              <line
                x1={cx + inner * Math.cos(angle)}
                y1={cy + inner * Math.sin(angle)}
                x2={cx + outer * Math.cos(angle)}
                y2={cy + outer * Math.sin(angle)}
                stroke={color}
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <circle
                cx={cx + (outer + 5) * Math.cos(angle)}
                cy={cy + (outer + 5) * Math.sin(angle)}
                r="2.4"
                fill={
                  ray === 2
                    ? 'var(--color-season-pine)'
                    : ray === 8
                      ? 'var(--color-season-berry)'
                      : color
                }
              />
            </g>
          );
        })}
        <path
          d={sparklePath(cx, cy, 8)}
          fill="var(--color-accent-strong)"
        />
      </g>
      {/* Brilhos satélites, menores e fora de fase */}
      <Sparkle cx={14} cy={18} r={6} fill="var(--color-accent)" delay="0.8s" />
      <Sparkle
        cx={84}
        cy={14}
        r={5}
        fill="var(--color-accent-deep)"
        delay="1.6s"
      />
      <Sparkle cx={86} cy={80} r={6.5} fill="var(--color-accent)" delay="0.4s" />
      <Sparkle
        cx={12}
        cy={84}
        r={4.5}
        fill="var(--color-accent-strong)"
        delay="2s"
      />
      <circle cx="26" cy="88" r="2" fill="var(--color-ink-faint)" opacity="0.5" />
      <circle cx="72" cy="90" r="2" fill="var(--color-ink-faint)" opacity="0.5" />
    </svg>
  );
};

/**
 * Brilho no canto do avatar (onde o gorrinho fica no Natal):
 * estrelinha âmbar com duas menores. Quem chama posiciona
 * (absolute) sobre um avatar decorativo, sem cobrir a inicial.
 */
export const NewYearAvatarSparkle: React.FC<{
  className?: string;
  now?: Date;
}> = ({ className = 'h-6 w-8', now }) => {
  if (!isNewYearSeason(now)) return null;
  return (
    <svg
      data-newyear-decor="avatar-sparkle"
      className={`pointer-events-none ${className}`}
      viewBox="0 0 48 36"
      aria-hidden="true"
      focusable="false"
    >
      <Sparkle
        cx={16}
        cy={16}
        r={11}
        fill="var(--color-accent-strong)"
        delay="0s"
      />
      <Sparkle cx={34} cy={8} r={6} fill="var(--color-accent)" delay="0.9s" />
      <Sparkle
        cx={38}
        cy={26}
        r={4.5}
        fill="var(--color-accent-deep)"
        delay="1.7s"
      />
    </svg>
  );
};

// Posições nas bordas: atrás do conteúdo, longe dos números.
const FIELD_SPARKLES = [
  { left: '4%', top: '16%', size: 16, delay: '0s' },
  { left: '8%', top: '66%', size: 11, delay: '1.3s' },
  { left: '93%', top: '30%', size: 13, delay: '2.1s' },
  { left: '46%', top: '5%', size: 10, delay: '0.6s' },
  { left: '90%', top: '74%', size: 14, delay: '1.8s' },
  { left: '72%', top: '10%', size: 11, delay: '2.6s' },
  { left: '3%', top: '42%', size: 12, delay: '0.3s' },
  { left: '95%', top: '8%', size: 10, delay: '1.1s' },
  { left: '84%', top: '90%', size: 12, delay: '2.3s' },
  { left: '30%', top: '93%', size: 10, delay: '1.5s' },
] as const;

const FIELD_DOTS = [
  { left: '12%', top: '38%' },
  { left: '24%', top: '82%' },
  { left: '50%', top: '44%' },
  { left: '64%', top: '90%' },
  { left: '76%', top: '34%' },
  { left: '95%', top: '66%' },
] as const;

/**
 * Campo de brilhos parados piscando devagar atrás do conteúdo:
 * tela cheia no login (variant="login") ou dentro do card da
 * Principal (variant="card", recortado pelo card). É o lugar da
 * neve do Natal, sem cair nada.
 */
export const NewYearSparkleField: React.FC<{
  now?: Date;
  variant?: 'login' | 'card';
  className?: string;
}> = ({ now, variant = 'login', className = '' }) => {
  if (!isNewYearSeason(now)) return null;
  const sparkles =
    variant === 'card' ? FIELD_SPARKLES.slice(0, 8) : FIELD_SPARKLES;
  return (
    <div
      data-newyear-decor="field"
      data-newyear-variant={variant}
      className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
      aria-hidden="true"
    >
      {sparkles.map((sparkle, i) => (
        <svg
          key={i}
          className="lumen-newyear-twinkle absolute"
          style={{
            left: sparkle.left,
            top: sparkle.top,
            width: `${sparkle.size}px`,
            height: `${sparkle.size}px`,
            animationDelay: sparkle.delay,
          }}
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d={sparklePath(12, 12, 11)}
            fill={SPARKLE_COLORS[i % SPARKLE_COLORS.length] ?? SPARKLE_COLORS[0]}
            fillOpacity={variant === 'card' ? 0.45 : 0.75}
          />
        </svg>
      ))}
      {FIELD_DOTS.map((dot, i) => (
        <span
          key={i}
          className="absolute h-1 w-1 rounded-full bg-ink-faint"
          style={{ left: dot.left, top: dot.top, opacity: 0.35 }}
        />
      ))}
    </div>
  );
};
