import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '../data/apiClient';
import { IconButton } from './ui/Button';
import { PWAInstallButton } from './PWAInstallButton';
import { WelcomeScreen } from './WelcomeScreen';
import { LumenLogo } from './LumenLogo';
import { AuthBackdrop } from './auth/AuthBackdrop';
import { ForgotForm } from './auth/ForgotForm';
import { LoginForm } from './auth/LoginForm';
import { RegisterForm } from './auth/RegisterForm';
import { ResetForm } from './auth/ResetForm';
import { useAuthForm, type AuthMode } from './auth/useAuthForm';
import { hasEnteredBefore, markHasEntered } from '../utils/returningUser';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
  /** Token de recovery vindo do link do e-mail (#access_token&type=recovery). */
  recoveryAccessToken?: string | null;
  /** Link de recuperação inválido/expirado detectado ao abrir o app. */
  recoveryError?: string | null;
  onPasswordReset?: () => void;
  /** E-mail pré-preenchido no retorno (logout/expiração). */
  initialEmail?: string;
  /** Aviso persistente (sessão expirada). */
  sessionNotice?: string;
}

const MODE_HEADING: Record<AuthMode, { title: string; subtitle: string }> = {
  login: { title: 'Bem-vindo de volta', subtitle: 'Entre para continuar.' },
  register: { title: 'Crie sua conta', subtitle: 'Leva menos de um minuto.' },
  forgot: {
    title: 'Esqueci minha senha',
    subtitle:
      'Informe seu e-mail e enviamos um link seguro para redefinir a senha.',
  },
  reset: {
    title: 'Definir nova senha',
    subtitle: 'Escolha uma nova senha para a sua conta.',
  },
};

/**
 * Tela de entrada: boas-vindas -> formulário, sem passo intermediário.
 * Quem já entrou neste aparelho (flag em utils/returningUser) pula o
 * carrossel e abre direto no formulário de login; o carrossel fica
 * para quem nunca viu o app, com caminho discreto de volta a ele.
 * O estado e o envio dos quatro modos vivem em useAuthForm; cada
 * modo renderiza o seu formulário (auth/LoginForm etc.) e o fundo
 * animado é o AuthBackdrop. Aqui fica só a casca: passos, logo,
 * título e as abas Entrar/Criar conta.
 */
export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  recoveryAccessToken = null,
  recoveryError = null,
  onPasswordReset,
  initialEmail = '',
  sessionNotice = '',
}) => {
  const form = useAuthForm({
    onAuthenticated,
    recoveryAccessToken,
    recoveryError,
    onPasswordReset,
    initialEmail,
    sessionNotice,
  });
  const { mode, switchMode } = form;
  // Passo inicial decidido de forma síncrona na primeira renderização
  // (sem piscar o carrossel): link de recuperação e quem já entrou
  // neste aparelho vão direto ao formulário — o modo inicial já é
  // login (reset, no caso do link). Só quem nunca viu o app começa
  // no carrossel.
  const [step, setStep] = useState<'welcome' | 'form'>(() =>
    recoveryAccessToken || recoveryError || hasEnteredBefore()
      ? 'form'
      : 'welcome'
  );
  const heading = MODE_HEADING[mode];

  // Troca de modo/passo: o controle clicado desmonta e o foco
  // cairia no body. Foca o título da tela nova (mesmo padrão da
  // EmailConfirmedScreen), sem roubar foco na abertura inicial.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRenderRef = useRef(true);
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    if (step === 'form') headingRef.current?.focus();
  }, [mode, step]);

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-surface pl-[calc(env(safe-area-inset-left)+1rem)] pr-[calc(env(safe-area-inset-right)+1rem)] pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)] [@media(max-height:760px)]:pt-[calc(env(safe-area-inset-top)+1rem)] [@media(max-height:760px)]:pb-[calc(env(safe-area-inset-bottom)+1rem)] text-ink-max">
      <AuthBackdrop showFinanceScene={step === 'form'} />

      {step === 'welcome' ? (
        <WelcomeScreen
          onRegister={() => {
            // Saiu do carrossel: já viu a apresentação e escolheu o
            // caminho — na próxima abertura vai direto ao login,
            // mesmo que abandone o formulário agora.
            markHasEntered();
            switchMode('register');
            setStep('form');
          }}
          onLogin={() => {
            // Direto ao formulário: a antiga tela "Bem-vindo de
            // volta!" só tinha "Continuar com E-mail" e custava um
            // toque; ela só volta a fazer sentido com login social.
            markHasEntered();
            switchMode('login');
            setStep('form');
          }}
        />
      ) : (
        <section className="relative w-full max-w-[420px]">
          {mode !== 'reset' && (
            <IconButton
              type="button"
              disabled={form.loading}
              onClick={() => setStep('welcome')}
              aria-label="Voltar para as boas-vindas"
              className="absolute -top-2 left-0 flex border border-border-soft bg-card text-ink-secondary-soft shadow-sm hover:text-ink-max-hover"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </IconButton>
          )}
          <div className="mb-10 flex flex-col items-center text-center">
            <LumenLogo className="h-11 w-11" />
            <span className="font-display mt-4 text-2xl font-bold tracking-tight">
              Lumen
            </span>
            <span className="mt-1 text-sm text-ink-muted-soft">
              Suas finanças, em um só lugar.
            </span>
          </div>

          <div className="rounded-panel border border-border-soft-faded bg-card p-card-lg shadow-raised shadow-elevation/[0.06] sm:p-card-2xl">
            <h1
              ref={headingRef}
              tabIndex={-1}
              className="font-display text-xl font-bold tracking-tight outline-none"
            >
              {heading.title}
            </h1>
            <p className="mt-1.5 text-sm text-ink-faint-soft">
              {heading.subtitle}
            </p>

            {(mode === 'login' || mode === 'register') && (
              <div
                role="tablist"
                aria-label="Entrar ou criar conta"
                className="mt-7 grid grid-cols-2 rounded-control bg-surface-soft-muted p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  disabled={form.loading}
                  onClick={() => switchMode('login')}
                  className={`min-h-11 cursor-pointer rounded-chip px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    mode === 'login'
                      ? 'bg-primary-max text-on-solid shadow-sm'
                      : 'text-ink-muted-soft hover:text-ink-max-hover'
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  disabled={form.loading}
                  onClick={() => switchMode('register')}
                  className={`min-h-11 cursor-pointer rounded-chip px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    mode === 'register'
                      ? 'bg-primary-max text-on-solid shadow-sm'
                      : 'text-ink-muted-soft hover:text-ink-max-hover'
                  }`}
                >
                  Criar conta
                </button>
              </div>
            )}

            {mode === 'login' && <LoginForm form={form} />}
            {mode === 'register' && <RegisterForm form={form} />}
            {mode === 'forgot' && <ForgotForm form={form} />}
            {mode === 'reset' && <ResetForm form={form} />}

            <PWAInstallButton variant="auth" />
          </div>

          <p className="mt-6 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted-soft">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Ambiente privado e isolado. Seus dados não são compartilhados.
          </p>

          {mode !== 'reset' && (
            <p className="mt-2 text-center">
              <button
                type="button"
                disabled={form.loading}
                onClick={() => setStep('welcome')}
                className="inline-flex min-h-[44px] cursor-pointer items-center px-3 text-sm font-semibold text-ink-muted-soft underline-offset-4 transition-colors hover:text-ink-max-hover hover:underline disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
              >
                Ver apresentação do Lumen
              </button>
            </p>
          )}
        </section>
      )}
    </main>
  );
};
