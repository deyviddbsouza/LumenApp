import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Eye,
  Mail,
  PiggyBank,
  Tags,
  Wallet,
} from 'lucide-react';

/**
 * Entrada de boas-vindas (antes do formulário): carrossel de benefícios
 * com mockup do app desenhado em JSX/CSS, na identidade Lumen
 * (off-white/slate/âmbar; escuro opcional via remapeamento em index.css).
 * Nenhuma lógica de autenticação mora aqui — só chama os callbacks.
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

export const LumenLogo: React.FC<{ className?: string }> = ({
  className = 'h-11 w-11',
}) => (
  <svg
    viewBox="0 0 28 28"
    className={`${className} text-accent-text-bright`}
    fill="none"
    aria-hidden="true"
  >
    <circle
      cx="14"
      cy="14"
      r="10"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeDasharray="47 16"
      transform="rotate(-25 14 14)"
    />
    <circle cx="14" cy="14" r="4.5" fill="#0F172A" />
  </svg>
);

/** Parte inferior do mockup: muda conforme o slide ativo. */
const MockupDetail: React.FC<{ slideId: string }> = ({ slideId }) => {
  if (slideId === 'planejamento') {
    return (
      <div className="space-y-3">
        <p className="text-xs font-semibold text-ink-muted-soft">Planejamento mensal</p>
        {[
          { label: 'Alimentação', pct: 72, note: 'restam R$ 280' },
          { label: 'Transporte', pct: 45, note: 'restam R$ 330' },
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
              R$ 1.248,90
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-card bg-surface-soft px-3 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-soft-muted text-ink-secondary-soft">
            <PiggyBank className="h-4 w-4" aria-hidden="true" />
          </span>
          <p className="text-xs font-semibold text-ink-deep">
            Orçamento em 80%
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
        { name: 'Conta principal', value: 'R$ 1.860,28', initial: 'C' },
        { name: 'Poupança', value: 'R$ 270,50', initial: 'P' },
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
          <span className="font-numbers text-xs font-bold text-income-text">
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
    className="animate-float relative mx-auto w-full max-w-[300px] [--tilt:0deg]"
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
        <p className="text-xs font-medium text-ink-on-dark">Saldo em contas</p>
        <p className="font-numbers mt-1 flex items-center gap-2 text-2xl font-bold">
          R$ 2.130,78
          <Eye className="h-4 w-4 text-ink-on-dark" />
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <p className="flex items-center gap-1 text-xs font-semibold text-income-soft-text">
              <ArrowUpRight className="h-3.5 w-3.5" /> Receitas
            </p>
            <p className="font-numbers mt-0.5 text-sm font-bold">R$ 5.400,00</p>
          </div>
          <div>
            <p className="flex items-center gap-1 text-xs font-semibold text-expense-soft-text">
              <ArrowDownRight className="h-3.5 w-3.5" /> Despesas
            </p>
            <p className="font-numbers mt-0.5 text-sm font-bold">R$ 3.269,22</p>
          </div>
        </div>
      </div>

      <div className="mt-4 min-h-[132px]">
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
  const touchStartX = useRef<number | null>(null);

  const goTo = useCallback((next: number) => {
    setIndex(((next % SLIDES.length) + SLIDES.length) % SLIDES.length);
  }, []);

  // Avanço automático suave; pausa em interação, aba oculta e
  // prefers-reduced-motion.
  useEffect(() => {
    if (paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      setIndex((prev) => (prev + 1) % SLIDES.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [paused]);

  const slide = SLIDES[index] ?? SLIDES[0];
  if (!slide) return null;

  return (
    <section
      className="relative mx-auto grid w-full max-w-5xl items-center gap-10 lg:grid-cols-2 lg:gap-16"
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

        <div aria-live="polite">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-ink-max sm:text-4xl">
            {slide.title}
          </h1>
          <p className="mx-auto mt-3 max-w-[38ch] text-base leading-relaxed text-ink-muted-soft lg:mx-0">
            {slide.subtitle}
          </p>
        </div>

        <div
          className="mt-7 flex items-center justify-center gap-2 lg:justify-start"
          role="group"
          aria-label="Escolher benefício"
        >
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setPaused(true);
                goTo(i);
              }}
              aria-label={`Benefício ${i + 1} de ${SLIDES.length}: ${s.title}`}
              aria-current={i === index ? 'true' : undefined}
              className="flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center"
            >
              <span
                className={`h-2 rounded-full transition-all duration-300 ${
                  i === index ? 'w-7 bg-accent-strong' : 'w-2 bg-track-strong'
                }`}
              />
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRegister}
          className="mt-4 flex min-h-14 w-full cursor-pointer items-center justify-center rounded-full bg-primary-max px-6 py-4 text-base font-bold text-on-solid shadow-float shadow-elevation/15 transition-colors hover:bg-primary-soft-hover active:scale-[0.99]"
        >
          Cadastrar
        </button>
        <button
          type="button"
          onClick={onLogin}
          className="mt-2 min-h-[44px] w-full cursor-pointer rounded-full px-6 py-3 text-base font-bold text-accent-text transition-colors hover:text-accent-text-deep-hover"
        >
          Já sou cadastrado
        </button>
      </div>
    </section>
  );
};

interface EntryScreenProps {
  onEmail: () => void;
  onRegister: () => void;
  onBack: () => void;
}

/** Passo intermediário do "Já sou cadastrado" (sem login social inventado). */
export const EntryScreen: React.FC<EntryScreenProps> = ({
  onEmail,
  onRegister,
  onBack,
}) => (
  <section className="relative mx-auto w-full max-w-[440px] text-center">
    <button
      type="button"
      onClick={onBack}
      aria-label="Voltar para as boas-vindas"
      className="absolute -top-2 left-0 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-border-soft bg-card text-ink-secondary-soft shadow-sm transition-colors hover:text-ink-max-hover"
    >
      <ArrowLeft className="h-5 w-5" aria-hidden="true" />
    </button>

    <div className="flex flex-col items-center pt-10">
      <span className="flex h-20 w-20 items-center justify-center rounded-panel border border-border-soft bg-card shadow-float shadow-elevation/10">
        <LumenLogo className="h-11 w-11" />
      </span>
      <h1 className="font-display mt-6 text-3xl font-bold tracking-tight text-ink-max">
        Bem-vindo de volta!
      </h1>
      <p className="mt-2 text-sm text-ink-muted-soft">
        Entre com seu e-mail para continuar.
      </p>
    </div>

    <button
      type="button"
      onClick={onEmail}
      className="mt-10 flex min-h-14 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full bg-accent px-6 py-4 text-base font-bold text-on-accent shadow-float shadow-accent-strong/25 transition-colors hover:bg-accent-hover active:scale-[0.99]"
    >
      <Mail className="h-5 w-5" aria-hidden="true" />
      Continuar com E-mail
    </button>
    <button
      type="button"
      onClick={onRegister}
      className="mt-2 min-h-[44px] w-full cursor-pointer rounded-full px-6 py-3 text-base font-bold text-accent-text transition-colors hover:text-accent-text-deep-hover"
    >
      Cadastrar
    </button>

    <p className="mt-8 text-xs leading-relaxed text-ink-muted-soft">
      Ambiente privado e isolado. Seus dados não são compartilhados.
    </p>
  </section>
);
