import React from 'react';
import {
  ChristmasLights,
  ChristmasSnow,
  ChristmasTree,
} from '../ChristmasDecor';
import {
  NewYearFireworks,
  NewYearSparkleField,
  NewYearSparkles,
} from '../NewYearDecor';

/**
 * Fundo decorativo da tela de autenticação: brilho âmbar sempre, e
 * o cenário financeiro animado (gráfico, barras, cards flutuantes)
 * só atrás do formulário — nas boas-vindas quem aparece é o
 * carrossel, sem competir com o fundo.
 *
 * Nada aqui pode parecer dado de verdade de quem está entrando:
 * valores vão mascarados (R$ ••••), sem percentual plausível, e o
 * card leva selo "Exemplo". Tudo aria-hidden (só ilustração).
 */
export const AuthBackdrop: React.FC<{ showFinanceScene: boolean }> = ({
  showFinanceScene,
}) => (
  <>
    <div
      className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_-5%,rgba(251,191,36,0.18),transparent),radial-gradient(ellipse_50%_40%_at_50%_110%,rgba(245,158,11,0.10),transparent)]"
      aria-hidden="true"
    />

    {/* Enfeites de Natal (só 1–26/dez): luzinhas penduradas abaixo
        da safe-area e neve bem leve no fundo. Decorativo, atrás do
        formulário/carrossel, sem tocar em leitura nem toque. */}
    <ChristmasSnow />
    <div className="pointer-events-none absolute inset-x-0 top-[env(safe-area-inset-top)]">
      <ChristmasLights />
    </div>
    {/* Árvore de Natal no canto inferior, atrás do formulário
        (só na época; some no celular pra não competir). */}
    <ChristmasTree className="absolute bottom-[calc(env(safe-area-inset-bottom)+1.5rem)] left-6 hidden h-32 w-[98px] sm:block" />
    <ChristmasTree className="absolute right-6 bottom-[calc(env(safe-area-inset-bottom)+1.5rem)] hidden h-24 w-[74px] lg:block" />

    {/* Enfeites de Ano Novo (só 27/dez–2/jan, quando o Natal
        sai): brilhos no fundo, franja abaixo da safe-area e
        fogos nos cantos. Decorativo, atrás do formulário. */}
    <NewYearSparkleField />
    <div className="pointer-events-none absolute inset-x-0 top-[env(safe-area-inset-top)]">
      <NewYearSparkles />
    </div>
    <NewYearFireworks className="absolute bottom-[calc(env(safe-area-inset-bottom)+1.5rem)] left-6 hidden h-32 w-32 sm:block" />
    <NewYearFireworks className="absolute right-6 bottom-[calc(env(safe-area-inset-bottom)+1.5rem)] hidden h-24 w-24 lg:block" />

    {/* Finance motion backdrop: animated chart, bars and floating cards */}
    {showFinanceScene && (
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <svg
          className="absolute bottom-0 left-1/2 h-[46vh] w-[160%] max-w-none -translate-x-1/2 opacity-70"
          viewBox="0 0 1200 420"
          preserveAspectRatio="none"
          fill="none"
        >
          <defs>
            <linearGradient id="lumen-chart-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0 360 L140 320 L280 345 L420 260 L560 290 L700 200 L840 235 L980 140 L1120 175 L1200 110 L1200 420 L0 420 Z"
            fill="url(#lumen-chart-fill)"
          />
          <path
            className="animate-chart-draw"
            d="M0 360 L140 320 L280 345 L420 260 L560 290 L700 200 L840 235 L980 140 L1120 175 L1200 110"
            stroke="#F59E0B"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M0 395 L180 375 L360 388 L540 340 L720 355 L900 300 L1080 318 L1200 275"
            stroke="#0F172A"
            strokeOpacity="0.14"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        <div className="animate-float absolute left-[6%] top-[16%] hidden lg:block rounded-card bg-card/80 backdrop-blur px-4 py-3 shadow-float shadow-elevation/5 [--tilt:-4deg]">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Saldo
            <span className="rounded-full bg-accent-tint px-2 py-0.5 text-xs font-bold normal-case tracking-normal text-accent-text">
              Exemplo
            </span>
          </p>
          <p className="font-numbers text-base font-bold text-ink">R$ ••••</p>
          <span className="mt-1.5 flex items-end gap-1">
            {[8, 12, 10, 16].map((h, i) => (
              <span
                key={i}
                className={`w-2 rounded-full ${i === 3 ? 'bg-accent' : 'bg-track-strong'}`}
                style={{ height: `${h}px` }}
              />
            ))}
          </span>
        </div>

        <div className="animate-float-slow absolute right-[6%] top-[22%] hidden lg:flex items-end gap-1.5 rounded-card bg-card/80 backdrop-blur px-4 py-3 shadow-float shadow-elevation/5 [--tilt:3deg]">
          {[26, 40, 32, 52, 44, 64].map((h, i) => (
            <span
              key={i}
              className={`animate-bar-grow w-2.5 rounded-full ${
                i === 5 ? 'bg-accent' : 'bg-track-strong'
              }`}
              style={{ height: `${h}px`, animationDelay: `${i * 0.35}s` }}
            />
          ))}
        </div>

        <div className="animate-float absolute right-[10%] bottom-[18%] hidden lg:block rounded-full bg-primary px-4 py-2 shadow-float shadow-elevation/20 [--tilt:2deg]">
          <p className="text-xs font-bold text-on-solid">
            <span className="font-numbers text-accent">+ R$ ••••</span> salário
          </p>
        </div>

        <div className="animate-float-slow absolute left-[9%] bottom-[24%] hidden lg:flex h-14 w-14 items-center justify-center rounded-full bg-accent shadow-float shadow-accent-strong/30 [--tilt:-6deg]">
          <span className="font-numbers text-lg font-black text-ink-max">R$</span>
        </div>
      </div>
    )}
  </>
);
