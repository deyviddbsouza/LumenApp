import { useEffect, useRef } from 'react';
import { registerHistoryLayer } from '../utils/historyNavigation';

/**
 * Modal accessibility + mobile keyboard behavior without a library:
 * - Escape closes only the topmost modal; Tab is trapped inside
 *   (including when focus starts on the card or escapes to <body>);
 * - the background is inert + aria-hidden while any modal is open,
 *   so keyboard and screen readers cannot reach behind the sheet;
 * - background scroll is locked (body position:fixed, restored after)
 *   so iOS cannot pan the page behind the sheet;
 * - the backdrop is anchored to the *visual* viewport
 *   (--lumen-vv-top/left/width/height + data-keyboard-open, consumed by
 *   .lumen-modal-backdrop in index.css): on iOS the layout viewport/dvh
 *   does not shrink when the keyboard opens and the page may pan/zoom
 *   underneath, so a plain fixed inset-0 sheet ends up behind the
 *   keyboard, pushed off-screen or glued to the lateral edges;
 * - the card is a flex column (header/footer in flow, only
 *   .lumen-modal-scroll scrolls) and the focused field is scrolled
 *   into that scroll area, re-checked when the visual viewport
 *   resizes (keyboard animation) — never scrollIntoView on the page,
 *   which would jump the background;
 * - autofocus only on fine pointers: on touch, auto-focusing a field
 *   pops the keyboard open over the sheet before the user asked;
 * - focus returns to the element that opened the modal on close.
 * Attach the returned ref to the dialog card; its parent must be the
 * backdrop element.
 */

let openModalCount = 0;
const modalStack: symbol[] = [];
let savedScrollY = 0;
let previousBodyStyles: Record<string, string> = {};
let inertedBackground: Array<{ el: HTMLElement; ariaHidden: string | null }> =
  [];

/**
 * Fundo inerte: tudo que é filho direto do <body> e não é um backdrop
 * de modal (o app em #root, principalmente) sai da ordem de Tab e da
 * árvore de acessibilidade enquanto houver modal aberto. Só o
 * primeiro modal aplica e só o último remove (folhas empilhadas).
 */
function inertBackground(backdrop: HTMLElement | null) {
  if (!backdrop || backdrop.parentElement !== document.body) return;
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child === backdrop) continue;
    if (child.classList.contains('lumen-modal-backdrop')) continue;
    inertedBackground.push({
      el: child,
      ariaHidden: child.getAttribute('aria-hidden'),
    });
    child.inert = true;
    child.setAttribute('inert', '');
    child.setAttribute('aria-hidden', 'true');
  }
}

function restoreBackground() {
  for (const { el, ariaHidden } of inertedBackground) {
    el.inert = false;
    el.removeAttribute('inert');
    if (ariaHidden === null) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', ariaHidden);
  }
  inertedBackground = [];
}

function lockBodyScroll(backdrop: HTMLElement | null) {
  if (openModalCount === 0) {
    savedScrollY = window.scrollY;
    const body = document.body;
    previousBodyStyles = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    };
    // overflow:hidden alone does not stop iOS from panning the page
    // when the keyboard opens; fixing the body does.
    body.style.overflow = 'hidden';
    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    inertBackground(backdrop);
  }
  openModalCount += 1;
}

function unlockBodyScroll() {
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount === 0) {
    const body = document.body;
    body.style.overflow = previousBodyStyles.overflow ?? '';
    body.style.position = previousBodyStyles.position ?? '';
    body.style.top = previousBodyStyles.top ?? '';
    body.style.left = previousBodyStyles.left ?? '';
    body.style.right = previousBodyStyles.right ?? '';
    body.style.width = previousBodyStyles.width ?? '';
    restoreBackground();
    window.scrollTo(0, savedScrollY);
  }
}

const FOCUSABLE_SELECTOR =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function useModalA11y<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
  options?: {
    /**
     * Botão voltar fecha o modal (padrão). Desligar só para folhas
     * que aparecem sozinhas (convite de instalação): empurrar
     * histórico sem o usuário abrir nada prenderia o voltar.
     */
    historyBack?: boolean;
  }
) {
  const containerRef = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const historyBack = options?.historyBack !== false;

  // Voltar do navegador/Android fecha o modal do topo em vez de
  // trocar de aba ou sair do app. O fechamento passa pelo mesmo
  // onClose do Escape (guarda de alterações não salvas inclusa).
  useEffect(() => {
    if (!open || !historyBack) return;
    const layer = registerHistoryLayer(() => onCloseRef.current());
    return () => layer.unregister();
  }, [open, historyBack]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const modalId = Symbol('modal');
    modalStack.push(modalId);

    const container = containerRef.current;
    const backdrop = container?.parentElement ?? null;
    lockBodyScroll(backdrop);

    // --- Keep the focused field visible inside the scroll area ---
    // Header/footer are in flow (flex column), so the scroll area's own
    // rect is exactly the region where a field is fully visible.
    let focusTimers: number[] = [];
    const scrollFieldIntoView = (field: HTMLElement) => {
      if (!container || !container.contains(field)) return;
      const scroller =
        field.closest<HTMLElement>('.lumen-modal-scroll') ?? container;
      const scrollerRect = scroller.getBoundingClientRect();
      const fieldRect = field.getBoundingClientRect();
      const topLimit = scrollerRect.top + 8;
      const bottomLimit = scrollerRect.bottom - 8;
      const behavior = window.matchMedia('(prefers-reduced-motion: reduce)')
        .matches
        ? 'auto'
        : 'smooth';
      if (fieldRect.top < topLimit) {
        scroller.scrollBy({ top: fieldRect.top - topLimit, behavior });
      } else if (fieldRect.bottom > bottomLimit) {
        scroller.scrollBy({ top: fieldRect.bottom - bottomLimit, behavior });
      }
    };
    const scheduleFieldScroll = (delays: number[], field?: HTMLElement) => {
      const active = field ?? document.activeElement;
      if (!(active instanceof HTMLElement)) return;
      if (!active.matches('input, select, textarea')) return;
      focusTimers.forEach((t) => window.clearTimeout(t));
      focusTimers = delays.map((delay) =>
        window.setTimeout(() => scrollFieldIntoView(active), delay)
      );
    };

    // --- Anchor the backdrop to the visual viewport (keyboard-safe) ---
    const vv = window.visualViewport;
    const syncVisualViewport = () => {
      if (!backdrop) return;
      if (vv) {
        backdrop.style.setProperty('--lumen-vv-top', `${vv.offsetTop}px`);
        backdrop.style.setProperty('--lumen-vv-left', `${vv.offsetLeft}px`);
        backdrop.style.setProperty('--lumen-vv-width', `${vv.width}px`);
        backdrop.style.setProperty('--lumen-vv-height', `${vv.height}px`);
        // Layout viewport height does not shrink with the iOS keyboard,
        // so a much shorter visual viewport means the keyboard is open
        // (CSS then drops the safe-area padding that caused the gap
        // between card and keyboard).
        backdrop.dataset.keyboardOpen =
          vv.height < window.innerHeight - 80 ? 'true' : 'false';
      } else {
        backdrop.style.removeProperty('--lumen-vv-top');
        backdrop.style.removeProperty('--lumen-vv-left');
        backdrop.style.removeProperty('--lumen-vv-width');
        backdrop.style.removeProperty('--lumen-vv-height');
        delete backdrop.dataset.keyboardOpen;
      }
      // The card resizes with the keyboard animation; a field that was
      // visible can end up clipped, so re-check after it settles.
      scheduleFieldScroll([80]);
    };
    syncVisualViewport();
    vv?.addEventListener('resize', syncVisualViewport);
    vv?.addEventListener('scroll', syncVisualViewport);
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches('input, select, textarea')) return;
      // The keyboard animates in (~300ms on iOS) and the visual
      // viewport shrinks during it: re-check after it settles.
      scheduleFieldScroll([60, 350], target);
    };
    container?.addEventListener('focusin', handleFocusIn);

    if (container) {
      const finePointer = window.matchMedia('(pointer: fine)').matches;
      if (finePointer) {
        const autofocus = container.querySelector<HTMLElement>('[data-autofocus]');
        const first = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        const field = container.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
        );
        (autofocus ?? field ?? first)?.focus({ preventScroll: true });
      } else {
        // Touch: focus the card itself so screen readers land in the
        // dialog without popping the keyboard over the sheet.
        container.tabIndex = -1;
        container.focus({ preventScroll: true });
      }
    }

    const getFocusables = () =>
      containerRef.current
        ? Array.from(
            containerRef.current.querySelectorAll<HTMLElement>(
              FOCUSABLE_SELECTOR
            )
          ).filter(
            (el) =>
              el.getAttribute('aria-hidden') !== 'true' &&
              (typeof el.checkVisibility !== 'function' ||
                el.checkVisibility())
          )
        : [];

    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== modalId) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !containerRef.current) return;
      const focusables = getFocusables();
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (!firstEl || !lastEl) {
        event.preventDefault();
        containerRef.current.focus({ preventScroll: true });
        return;
      }
      const active = document.activeElement;
      const inside =
        active instanceof HTMLElement &&
        containerRef.current.contains(active) &&
        active !== containerRef.current;
      // Foco no card (toque), no <body> (clique no backdrop) ou fora
      // do modal: Tab/Shift+Tab entra pelo extremo certo em vez de
      // vazar para a página atrás da folha.
      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? lastEl : firstEl).focus();
      } else if (event.shiftKey && active === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && active === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);

    // Foco programático/clique que escape do modal do topo volta pra
    // dentro (o fundo inerte já bloqueia Tab e clique na prática).
    const handleFocusGuard = (event: FocusEvent) => {
      if (modalStack[modalStack.length - 1] !== modalId) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (containerRef.current?.contains(target)) return;
      const focusables = getFocusables();
      (focusables[0] ?? containerRef.current)?.focus({
        preventScroll: true,
      });
    };
    document.addEventListener('focusin', handleFocusGuard);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('focusin', handleFocusGuard);
      container?.removeEventListener('focusin', handleFocusIn);
      focusTimers.forEach((t) => window.clearTimeout(t));
      vv?.removeEventListener('resize', syncVisualViewport);
      vv?.removeEventListener('scroll', syncVisualViewport);
      backdrop?.style.removeProperty('--lumen-vv-top');
      backdrop?.style.removeProperty('--lumen-vv-left');
      backdrop?.style.removeProperty('--lumen-vv-width');
      backdrop?.style.removeProperty('--lumen-vv-height');
      if (backdrop) delete backdrop.dataset.keyboardOpen;
      const idx = modalStack.indexOf(modalId);
      if (idx >= 0) modalStack.splice(idx, 1);
      unlockBodyScroll();
      // O gatilho pode ter sumido (ex.: item excluído): só devolve o
      // foco se ele ainda existir e estiver habilitado.
      if (
        previouslyFocused?.isConnected &&
        !previouslyFocused.hasAttribute('disabled')
      ) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open]);

  return containerRef;
}
