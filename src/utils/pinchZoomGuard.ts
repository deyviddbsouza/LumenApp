/**
 * Pinça (pinch zoom) no iPhone/PWA quebrava o app: o visualViewport
 * amplia, a barra inferior fixa e as safe areas ficam fora do lugar
 * e o conteúdo aparece cortado atrás da navegação (print do Deyvid,
 * 2026-12-17: "Fazendo pinça com dedo acontece isso").
 *
 * Trade-off consciente de acessibilidade: travar a pinça impede
 * ampliar a tela com os dedos (WCAG 1.4.4 prefere zoom livre). O
 * Lumen é um app financeiro de layout fixo (barra inferior, modais
 * com safe area, alvos ≥44px, piso de fonte 12px e contraste
 * ≥4,5:1); o zoom do navegador não reflui esse layout, só o
 * recorta. Se um dia houver ajuste de tamanho de texto no app,
 * revisitar e liberar a pinça. A trava é em camadas, da menos para
 * a mais restritiva:
 * 1. `touch-action: pan-x pan-y` no body (sem pinch-zoom);
 * 2. viewport com maximum-scale=1 (PWA/Android respeitam; o Safari
 *    do navegador ignora de propósito);
 * 3. este guarda: gesturestart/change/end (iOS) e touchmove com
 *    2+ dedos são cancelados — rolagem com 1 dedo intacta.
 */

interface GestureEventLike {
  preventDefault: () => void;
}

interface TouchMoveEventLike {
  touches: ArrayLike<unknown>;
  preventDefault: () => void;
}

export function preventGestureZoom(event: GestureEventLike): void {
  event.preventDefault();
}

export function preventMultiTouchZoom(event: TouchMoveEventLike): void {
  if (event.touches.length > 1) event.preventDefault();
}

/** Instala o guarda; devolve a função que o remove. */
export function installPinchZoomGuard(
  target: Pick<
    Document,
    'addEventListener' | 'removeEventListener'
  > = document
): () => void {
  const gestureOptions = { passive: false } as AddEventListenerOptions;
  target.addEventListener(
    'gesturestart',
    preventGestureZoom as unknown as EventListener,
    gestureOptions
  );
  target.addEventListener(
    'gesturechange',
    preventGestureZoom as unknown as EventListener,
    gestureOptions
  );
  target.addEventListener(
    'gestureend',
    preventGestureZoom as unknown as EventListener,
    gestureOptions
  );
  target.addEventListener(
    'touchmove',
    preventMultiTouchZoom as unknown as EventListener,
    gestureOptions
  );
  return () => {
    target.removeEventListener(
      'gesturestart',
      preventGestureZoom as unknown as EventListener
    );
    target.removeEventListener(
      'gesturechange',
      preventGestureZoom as unknown as EventListener
    );
    target.removeEventListener(
      'gestureend',
      preventGestureZoom as unknown as EventListener
    );
    target.removeEventListener(
      'touchmove',
      preventMultiTouchZoom as unknown as EventListener
    );
  };
}
