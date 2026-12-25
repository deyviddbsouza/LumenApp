import React, { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import { LumenLogo } from './LumenLogo';
import { SobreDocContent, SOBRE_DOCS } from './SobreDocContent';
import { TERMS_VERSION } from '../utils/termsVersion';
import { SECTION_LABELS } from '../utils/sectionLabels';
import type { PublicDoc } from '../utils/publicDocRoute';

/*
 * Página pública de Privacidade/Termos (/privacidade, /termos):
 * mesma fonte única do Perfil e do cadastro (SobreDocContent), sem
 * login, sem sessão e sem carregar dados — quem recebe o link lê o
 * texto vigente antes de criar conta. Identidade do login: logo,
 * "Lumen", off-white/branco/slate com âmbar, tokens (o tema escuro
 * opcional vale aqui também, via html.dark). Links são navegação de
 * página inteira de propósito: entrar no app é outra abertura.
 */

const OTHER_DOC: Record<PublicDoc, { href: string; label: string }> = {
  privacidade: { href: '/termos', label: 'Termos de Uso' },
  termos: { href: '/privacidade', label: 'Política de Privacidade' },
};

export const PublicDocPage: React.FC<{ doc: PublicDoc }> = ({ doc }) => {
  const other = OTHER_DOC[doc];

  useEffect(() => {
    document.title = `${SOBRE_DOCS[doc].title} — Lumen`;
  }, [doc]);

  return (
    <div className="min-h-dvh bg-surface text-ink">
      <div className="mx-auto w-full max-w-3xl pl-[calc(env(safe-area-inset-left)+1rem)] pr-[calc(env(safe-area-inset-right)+1rem)] pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+2.5rem)] sm:pl-[calc(env(safe-area-inset-left)+1.5rem)] sm:pr-[calc(env(safe-area-inset-right)+1.5rem)]">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <a
            href="/"
            className="flex min-h-[44px] items-center gap-2.5 rounded-control pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            aria-label="Lumen — ir para o app"
          >
            <LumenLogo className="h-9 w-9 shrink-0" />
            <span className="flex flex-col">
              <span className="font-display text-xl font-bold leading-tight tracking-tight">
                Lumen
              </span>
              <span className="text-xs leading-tight text-ink-muted">
                Suas finanças, em um só lugar.
              </span>
            </span>
          </a>
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
          >
            Entrar no Lumen
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </a>
        </header>

        <main className="mt-6 rounded-panel border border-border-soft-faded bg-card p-card-lg shadow-card sm:p-card-2xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-accent-text">
            Documento público · sem precisar de conta
          </p>
          <h1 className="font-display mt-2 text-2xl font-bold tracking-tight break-words sm:text-3xl">
            {SOBRE_DOCS[doc].title}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted break-words">
            Versão vigente de 21 de dezembro de 2026 ({TERMS_VERSION}) — o
            mesmo texto exibido no cadastro e no Perfil do app.
          </p>
          <div className="mt-6">
            <SobreDocContent doc={doc} hideHeader />
          </div>
        </main>

        <footer className="mt-6 flex flex-col gap-2">
          <nav
            aria-label="Documentos do Lumen"
            className="flex flex-wrap items-center gap-2"
          >
            <a
              href={other.href}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-border bg-card px-5 py-2.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
            >
              Ler também: {other.label}
            </a>
            <a
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center px-3 py-2.5 text-sm font-bold text-accent-text transition-colors hover:text-accent-text-deep-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring rounded-full"
            >
              Entrar no Lumen
            </a>
          </nav>
          <p className="px-1 text-xs leading-relaxed text-ink-muted break-words">
            Lumen — ferramenta pessoal de organização financeira. Este
            documento também fica disponível dentro do app, em{' '}
            {SECTION_LABELS.profile} → Sobre.
          </p>
        </footer>
      </div>
    </div>
  );
};
