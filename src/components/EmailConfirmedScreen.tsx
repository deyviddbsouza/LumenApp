import { useEffect, useRef } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import { LumenLogo } from './WelcomeScreen';
import type { EmailConfirmationReturn } from '../utils/emailConfirmation';

/**
 * Tela pós-confirmação de e-mail (retorno do link do Supabase).
 * Identidade Lumen (off-white/slate/âmbar; escuro via remapeamento
 * em index.css). Não autentica ninguém: só confirma e entrega o
 * usuário ao app (se já houver sessão local) ou ao login.
 */
interface EmailConfirmedScreenProps {
  result: EmailConfirmationReturn;
  /** Já existe sessão local válida: o botão leva direto ao app. */
  hasSession: boolean;
  onContinue: () => void;
}

export function EmailConfirmedScreen({
  result,
  hasSession,
  onContinue,
}: EmailConfirmedScreenProps) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Leitor de tela e teclado começam pelo título da tela nova.
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  const confirmed = result.kind === 'confirmed';

  return (
    <main
      role={confirmed ? 'status' : 'alert'}
      className="flex min-h-dvh flex-col items-center justify-center bg-surface px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)] text-ink"
    >
      <div className="w-full max-w-sm rounded-panel border border-border bg-card px-6 py-8 text-center shadow-sm sm:px-8">
        <div className="flex items-center justify-center gap-2.5">
          <LumenLogo className="h-9 w-9" />
          <span className="font-display text-2xl font-bold tracking-tight">
            Lumen
          </span>
        </div>

        <div
          className={`mx-auto mt-7 flex h-16 w-16 items-center justify-center rounded-full ${
            confirmed
              ? 'bg-accent text-on-accent'
              : 'bg-danger-tint-strong text-danger-text'
          }`}
          aria-hidden="true"
        >
          {confirmed ? (
            <Check className="h-8 w-8" strokeWidth={3} />
          ) : (
            <AlertTriangle className="h-8 w-8" strokeWidth={2.5} />
          )}
        </div>

        <h1
          ref={titleRef}
          tabIndex={-1}
          className="font-display mt-5 text-2xl font-bold tracking-tight outline-none"
        >
          {confirmed ? 'E-mail confirmado!' : 'Link expirado ou inválido'}
        </h1>

        {confirmed ? (
          <p className="mt-2.5 text-sm leading-relaxed text-ink-muted-soft">
            Sua conta está pronta. Agora é só entrar e organizar suas
            finanças.
          </p>
        ) : (
          <>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-muted-soft">
              Este link de confirmação não é mais válido — ele pode ter
              expirado ou já ter sido usado.
            </p>
            <p className="mt-2.5 text-sm leading-relaxed text-ink-muted-soft">
              Para receber um novo link, entre com seu e-mail e senha —
              enviaremos um novo e-mail de confirmação para você.
            </p>
          </>
        )}

        <button
          type="button"
          onClick={onContinue}
          className="mt-7 flex min-h-12 w-full cursor-pointer items-center justify-center rounded-control bg-accent px-5 py-3 text-sm font-bold text-on-accent transition-colors hover:bg-accent-hover active:scale-[0.99]"
        >
          {confirmed
            ? 'Entrar no Lumen'
            : hasSession
              ? 'Voltar ao Lumen'
              : 'Ir para o login'}
        </button>
      </div>
    </main>
  );
}
