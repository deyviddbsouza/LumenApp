import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import { IntroSplash } from './components/IntroSplash.tsx';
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

// A intro fica fora do App para não remontar (e reiniciar a animação)
// quando ele troca entre loading, login e tela principal.
createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <IntroSplash />
  </>
);
