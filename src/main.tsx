import { Suspense, lazy } from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { IntroSplash } from './components/IntroSplash.tsx';
import { publicDocFromPathname } from './utils/publicDocRoute.ts';

// Páginas públicas /privacidade e /termos: fora do bundle inicial,
// quem usa o app não baixa a moldura pública (o texto em si já vive
// em SobreDocContent, compartilhado com Perfil e cadastro).
const PublicDocPage = lazy(() =>
  import('./components/PublicDocPage.tsx').then((m) => ({
    default: m.PublicDocPage,
  }))
);
import { installEnterKeyNext } from './utils/enterKeyNext.ts';
import { installPinchZoomGuard } from './utils/pinchZoomGuard.ts';
// Fontes hospedadas localmente (font-display: swap nos @font-face do
// Fontsource) — sem Google Fonts: sem requisição bloqueante nem terceiros.
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/sora';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let isReloading = false;

  const triggerSafeReload = () => {
    if (isReloading) return;
    try {
      const lastReload = Number(sessionStorage.getItem('lumen_sw_reload_at') || '0');
      if (Date.now() - lastReload < 5000) return;
      sessionStorage.setItem('lumen_sw_reload_at', String(Date.now()));
    } catch {
      // ignore storage errors in restricted contexts
    }
    isReloading = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    triggerSafeReload();
  });

  let lastUpdateCheckAt = 0;
  const checkForSWUpdate = (registration?: ServiceWorkerRegistration) => {
    if (!registration) return;
    const now = Date.now();
    if (now - lastUpdateCheckAt < 10_000) return;
    lastUpdateCheckAt = now;
    registration.update().catch(() => {});
  };

  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateSW(true);
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      checkForSWUpdate(registration);

      const handleResume = () => {
        if (document.visibilityState === 'hidden') return;
        checkForSWUpdate(registration);
      };

      document.addEventListener('visibilitychange', handleResume);
      window.addEventListener('focus', handleResume);
      window.addEventListener('pageshow', handleResume);
      window.addEventListener('online', handleResume);

      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          checkForSWUpdate(registration);
        }
      }, 30_000);
    },
  });
}

// Enter em campo com enterKeyHint="next" avança o foco em vez de
// submeter o formulário no meio (ver utils/enterKeyNext).
installEnterKeyNext();

// Pinça no iPhone/PWA recortava o layout fixo (barra inferior e
// safe areas fora do lugar): guarda de gesto, rolagem intacta.
installPinchZoomGuard();

// Documento público (/privacidade, /termos): sem App — nada de
// sessão, intro ou convite de instalação cobrindo a leitura; o
// useAuth nem monta, então hash de e-mail não interfere aqui.
const publicDoc =
  typeof window !== 'undefined'
    ? publicDocFromPathname(window.location.pathname)
    : null;

// A intro fica fora do App para não remontar (e reiniciar a animação)
// quando ele troca entre loading, login e tela principal.
createRoot(document.getElementById('root')!).render(
  publicDoc ? (
    <ErrorBoundary variant="fullscreen" label="public-doc">
      <Suspense fallback={<div className="min-h-dvh bg-surface" />}>
        <PublicDocPage doc={publicDoc} />
      </Suspense>
    </ErrorBoundary>
  ) : (
    <>
      {/* Último recurso: um erro fora das telas protegidas mostra o
          fallback em tela cheia em vez de deixar o app em branco. */}
      <ErrorBoundary variant="fullscreen" label="app">
        <App />
      </ErrorBoundary>
      {/* A intro é só enfeite: se ela falhar, some sem derrubar o app. */}
      <ErrorBoundary label="intro" fallback={null}>
        <IntroSplash />
      </ErrorBoundary>
    </>
  )
);
