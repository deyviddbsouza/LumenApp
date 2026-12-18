import { Button, IconButton } from './ui/Button';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  Pause,
  Play,
  ArrowUpRight,
  Bell,
  Eye,
  PiggyBank,
  Tags,
  Wallet,
} from 'lucide-react';
import { LumenLogo } from './LumenLogo';

/**
 * Entrada de boas-vindas (antes do formulário): carrossel de benefícios
 * com mockup do app desenhado em JSX/CSS, na identidade Lumen
 * (off-white/slate/âmbar; escuro opcional via remapeamento em index.css).
 * Nenhuma lógica de autenticação mora aqui — só chama os callbacks.
 *
 * O mockup é ilustração, não conta de ninguém: valores mascarados
 * (R$ ••••), selo "Exemplo" legível e tudo aria-hidden.
 */

interface WelcomeScreenProps {
  onRegister: () => void;
  onLogin: () => void;
}

interface Slide {
  id: string;
  title: string;
  subtitle: string;
}

const SLIDES: Slide[] = [
  {
    id: 'saldo',
    title: 'O jeito mais fácil de controlar suas finanças',
    subtitle:
      'Cadastre-se, crie planejamentos, controle todos os seus gastos e muito mais!',
  },
  {
    id: 'planejamento',
    title: 'Planejamento mensal sem planilha',
    subtitle:
      'Defina limites por categoria e acompanhe quanto ainda resta — ou quanto já passou.',
  },
  {
    id: 'lembretes',
    title: 'Nunca perca um vencimento',
    subtitle:
      'Avisos de fatura vencendo, lançamento pendente e orçamento chegando no limite.',
  },
  {
    id: 'categorias',
    title: 'Categorias do seu jeito',
    subtitle:
      'Crie categorias com ícone próprio e importe o extrato do banco em segundos.',
  },
];

const AUTO_ADVANCE_MS = 4500;

/** Parte inferior do mockup: muda conforme o slide ativo. */
const MockupDetail: React.FC<{ slideId: string }> = ({ slideId }) => {
  if (slideId === 'planejamento') {
    return (
      <div className="space-y-3">
        <p className="text-xs font-semibold text-ink-muted-soft">Planejamento mensal</p>
        {[
          { label: 'Alimentação', pct: 72, note: 'restam R$ •••' },
          { label: 'Transporte', pct: 45, note: 'restam R$ •••' },
        ].map((row) => (
          <div key={row.label}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-semibold text-ink-deep">{row.label}</span>
              <span className="font-numbers text-xs text-ink-muted-soft">{row.note}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-soft-muted">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${row.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (slideId === 'lembretes') {
    return (
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-ink-muted-soft">Avisos</p>
        <div className="flex items-center gap-2.5 rounded-card bg-accent-tint px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent">
            <Bell className="h-4 w-4" aria-hidden="true" />
          </span>
          <p className="text-xs font-semibold text-ink-deep">
            Fatura vence em 3 dias
            <span className="font-numbers block font-medium text-ink-muted-soft">
              R$ ••••
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-card bg-surface-soft px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-soft-muted text-ink-secondary-soft">
            <PiggyBank className="h-4 w-4" aria-hidden="true" />
          </span>
          <p className="text-xs font-semibold text-ink-deep">
            Orçamento perto do limite
            <span className="block font-medium text-ink-muted-soft">Alimentação</span>
          </p>
        </div>
      </div>
    );
  }
  if (slideId === 'categorias') {
    return (
      <div className="space-y-2.5">
        <p className="text-xs font-semibold text-ink-muted-soft">Categorias</p>
        <div className="flex flex-wrap gap-2">
          {['Mercado', 'Pets', 'Games', 'Viagem', 'Assinaturas'].map((label) => (
            <span
              key={label}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface-soft-muted px-3 py-1.5 text-xs font-semibold text-ink-secondary-soft"
            >
              <Tags className="h-3.5 w-3.5 text-accent-text" aria-hidden="true" />
              {label}
            </span>
          ))}
        </div>
        <p className="text-xs text-ink-muted-soft">
          Importação de extrato OFX/CSV com categoria automática.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <p className="text-xs font-semibold text-ink-muted-soft">Contas</p>
      {[
        { name: 'Conta principal', value: 'R$ ••••', initial: 'C' },
        { name: 'Poupança', value: 'R$ ••••', initial: 'P' },
      ].map((account) => (
        <div
          key={account.name}
          className="flex items-center gap-2.5 rounded-card bg-surface-soft px-3 py-2.5"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-max text-xs font-bold text-on-solid">
            {account.initial}
          </span>
          <p className="min-w-0 flex-1 break-words text-xs font-semibold text-ink-deep">
            {account.name}
          </p>
          <span className="font-numbers text-xs font-bold text-ink">
            {account.value}
          </span>
        </div>
      ))}
    </div>
  );
};

/** Mockup do app (celular) desenhado em JSX/CSS, sem imagem externa. */
const AppMockup: React.FC<{ slideId: string }> = ({ slideId }) => (
  <div
    className="animate-float relative mx-auto w-full max-w-[300px] [@media(max-height:760px)]:max-w-[228px] [--tilt:0deg]"
    aria-hidden="true"
  >
    <div className="rounded-hero border border-border-soft bg-card p-4 shadow-sheet shadow-elevation/10">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2">
          <LumenLogo className="h-6 w-6" />
          <span className="font-display text-sm font-bold text-ink-max">Lumen</span>
        </span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-tint text-accent-text">
          <Wallet className="h-4 w-4" />
        </span>
      </div>

      <div className="mt-4 rounded-panel bg-primary-max p-card text-on-solid">
        <p className="flex items-center justify-between gap-2 text-xs font-medium text-ink-on-dark">
          Saldo em contas
          <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-on-accent">
            Exemplo
          </span>
        </p>
        <p className="font-numbers mt-1 flex items-center gap-2 text-2xl font-bold">
          R$ ••••
          <Eye className="h-4 w-4 text-ink-on-dark" />
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <p className="flex items-center gap-1 text-xs font-semibold text-income-soft-text">
              <ArrowUpRight className="h-3.5 w-3.5" /> Receitas
            </p>
            <p className="font-numbers mt-0.5 text-sm font-bold">R$ ••••</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-xs font-semibold text-expense-soft-text">
              <ArrowDownRight className="h-3.5 w-3.5" /> Despesas
            </p>
            <p className="font-numbers mt-0.5 text-sm font-bold">R$ ••••</p>
          </div>
        </div>
      </div>

      <div className="mt-4 min-h-[132px] [@media(max-height:760px)]:mt-3 [@media(max-height:760px)]:min-h-[104px]">
        <MockupDetail slideId={slideId} />
      </div>
    </div>
  </div>
);

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  onRegister,
  onLogin,
}) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // Pausa manual (WCAG 2.2.2): diferente da pausa temporária de
  // hover/foco/toque, esta só sai quando a pessoa manda retomar.
  const [userPaused, setUserPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  const goTo = useCallback((next: number) => {
    setIndex(((next % SLIDES.length) + SLIDES.length) % SLIDES.length);
  }, []);

  // Avanço automático suave; pausa em interação, aba oculta e
  // prefers-reduced-motion.
  useEffect(() => {
    if (paused || userPaused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setIndex((prev) => (prev + 1) % SLIDES.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [paused, userPaused]);

  const slide = SLIDES[index] ?? SLIDES[0];
  if (!slide) return null;

  return (
    <section
      className="relative mx-auto grid w-full max-w-5xl items-center gap-6 sm:gap-10 [@media(max-height:760px)]:gap-4 lg:grid-cols-2 lg:gap-16"
      aria-roledescription="carrossel"
      aria-label="Benefícios do Lumen"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onTouchStart={(e) => {
        setPaused(true);
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchStartX.current;
        touchStartX.current = null;
        if (start === null) return;
        const end = e.changedTouches[0]?.clientX ?? start;
        if (Math.abs(end - start) < 40) return;
        goTo(index + (end < start ? 1 : -1));
      }}
    >
      <div className="relative order-1">
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/25 blur-3xl"
          aria-hidden="true"
        />
        <AppMockup slideId={slide.id} />
      </div>

      <div className="order-2 mx-auto w-full max-w-[440px] text-center lg:mx-0 lg:text-left">
        <div className="mb-6 hidden items-center gap-2.5 lg:flex">
          <LumenLogo className="h-9 w-9" />
          <span className="font-display text-xl font-bold tracking-tight text-ink-max">
            Lumen
          </span>
        </div>

        {/* Sem aria-live: conteúdo que gira sozinho não pode
            interromper o leitor de tela; os dots nomeiam cada
            benefício e o botão de pausa para o avanço. */}
        <div>
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-ink-max sm:text-4xl [@media(max-height:760px)]:text-2xl">
            {slide.title}
          </h1>
          <p className="mx-auto mt-3 max-w-[38ch] text-base leading-relaxed text-ink-muted-soft [@media(max-height:760px)]:mt-2 [@media(max-height:760px)]:text-sm lg:mx-0">
            {slide.subtitle}
          </p>
        </div>

        <div
          className="mt-7 flex items-center justify-center gap-2 [@media(max-height:760px)]:mt-3 lg:justify-start"
          role="group"
          aria-label="Escolher benefício"
        >
          {SLIDES.map((s, i) => (
            <IconButton shape="rounded"
              key={s.id}
              type="button"
              onClick={() => {
                setPaused(true);
                goTo(i);
              }}
              aria-label={`Benefício ${i + 1} de ${SLIDES.length}: ${s.title}`}
              aria-current={i === index ? 'true' : undefined}
              className="flex"
            >
              <span
                className={`h-2 rounded-full transition-all duration-200 ${
                  i === index ? 'w-7 bg-accent-strong' : 'w-2 bg-track-strong'
                }`}
              />
            </IconButton>
          ))}
          <IconButton
            shape="rounded"
            type="button"
            onClick={() => setUserPaused((prev) => !prev)}
            aria-label={
              userPaused
                ? 'Retomar avanço automático'
                : 'Pausar avanço automático'
            }
            aria-pressed={userPaused}
            className="flex text-ink-muted-soft hover:text-ink-max-hover"
          >
            {userPaused ? (
              <Play className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Pause className="h-4 w-4" aria-hidden="true" />
            )}
          </IconButton>
        </div>

        <Button variant="dark" size="lg"
          type="button"
          onClick={onRegister}
          className="mt-4 flex w-full shadow-float shadow-elevation/15 active:scale-[0.99]"
        >
          Cadastrar
        </Button>
        <Button variant="ghost" size="lg"
          type="button"
          onClick={onLogin}
          className="mt-2 w-full"
        >
          Já sou cadastrado
        </Button>
      </div>
    </section>
  );
};

