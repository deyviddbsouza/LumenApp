/**
 * Setup dos testes de interface (preload do `bun test`, ver bunfig.toml).
 *
 * Registra o happy-dom como DOM global para o Testing Library renderizar
 * as telas de verdade. Os testes de lógica pura não tocam no DOM e não
 * são afetados.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { afterEach } from 'bun:test';
import { HAS_ENTERED_KEY } from '../../src/utils/returningUser';
import {
  INSTALL_INVITE_DISMISSED_KEY,
  INSTALL_INVITE_INSTALLED_KEY,
} from '../../src/utils/installInvite';
import { resetPWAInstallStateForTests } from '../../src/hooks/usePWAInstall';

GlobalRegistrator.register({ url: 'http://localhost/' });

// React 19: ambiente de act() para render/fireEvent do Testing Library.
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom não implementa matchMedia; o app usa para pointer fino
// (autofoco de modal) e prefers-reduced-motion. Padrão dos testes:
// ponteiro fino (desktop) e sem redução de movimento.
window.matchMedia = (query: string) =>
  ({
    matches: query.includes('pointer: fine'),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

// useModalA11y restaura a rolagem ao fechar; happy-dom não rola.
window.scrollTo = () => {};

// Limpa a árvore renderizada entre testes (o auto-cleanup do RTL
// depende de globals do Jest/Vitest, que o Bun não expõe).
const { cleanup } = await import('@testing-library/react');
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.body.removeAttribute('style');
  // A flag "já entrou aqui" é gravada ao passar pela entrada: sem
  // limpar, um teste que entra mudaria o passo inicial (carrossel
  // -> login direto) dos testes seguintes que renderizam AuthScreen.
  window.localStorage.removeItem(HAS_ENTERED_KEY);
  // Convite de instalação: recusa/instalado e o prompt nativo
  // capturado (estado global do hook) não vazam entre testes.
  window.localStorage.removeItem(INSTALL_INVITE_DISMISSED_KEY);
  window.localStorage.removeItem(INSTALL_INVITE_INSTALLED_KEY);
  resetPWAInstallStateForTests();
});
