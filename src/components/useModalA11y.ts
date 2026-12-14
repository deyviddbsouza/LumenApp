import { useEffect, useRef } from 'react';

/**
 * Modal accessibility + mobile keyboard behavior without a library:
 * - Escape closes only the topmost modal; Tab is trapped inside;
 * - background scroll is locked (body position:fixed, restored after)
 *   so iOS cannot pan the page behind the sheet;
 * - the backdrop is anchored to the *visual* viewport
 *   (--lumen-vv-top/--lumen-vv-height, consumed by .lumen-modal-backdrop
 *   in index.css): on iOS the layout viewport/dvh does not shrink when
 *   the keyboard opens, so a plain fixed inset-0 sheet ends up behind
 *   the keyboard with its header pushed off-screen;
 * - the focused field is scrolled into view inside the card (never
 *   scrollIntoView on the page, which would jump the background);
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

function lockBodyScroll() {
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
    window.scrollTo(0, savedScrollY);
  }
}

const FOCUSABLE_SELECTOR =
  'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function useModalA11y<T extends HTMLElement>(
  open: boolean,
  onClose: () => void
) {
  const containerRef = useRef<T | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const modalId = Symbol('modal');
    modalStack.push(modalId);
    lockBodyScroll();

    const container = containerRef.current;
    const backdrop = container?.parentElement ?? null;

    // --- Anchor the backdrop to the visual viewport (keyboard-safe) ---
    const vv = window.visualViewport;
    const syncVisualViewport = () => {
      if (!backdrop) return;
      if (vv) {
        backdrop.style.setProperty('--lumen-vv-top', `${vv.offsetTop}px`);
        backdrop.style.setProperty('--lumen-vv-height', `${vv.height}px`);
      } else {
        backdrop.style.removeProperty('--lumen-vv-top');
        backdrop.style.removeProperty('--lumen-vv-height');
      }
    };
    syncVisualViewport();
    vv?.addEventListener('resize', syncVisualViewport);
    vv?.addEventListener('scroll', syncVisualViewport);

    // --- Keep the focused field visible inside the card ---
    let focusTimers: number[] = [];
    const scrollFieldIntoView = (field: HTMLElement) => {
      if (!container) return;
      const cardRect = container.getBoundingClientRect();
      const fieldRect = field.getBoundingClientRect();
      // Leave room for the sticky header/footer.
      const topLimit = cardRect.top + 72;
      const bottomLimit = cardRect.bottom - 88;
      if (fieldRect.top < topLimit) {
        container.scrollBy({ top: fieldRect.top - topLimit, behavior: 'smooth' });
      } else if (fieldRect.bottom > bottomLimit) {
        container.scrollBy({ top: fieldRect.bottom - bottomLimit, behavior: 'smooth' });
      }
    };
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches('input, select, textarea')) return;
      // The keyboard animates in (~300ms on iOS) and the visual
      // viewport shrinks during it: re-check after it settles.
      focusTimers.forEach((t) => window.clearTimeout(t));
      focusTimers = [60, 350].map((delay) =>
        window.setTimeout(() => scrollFieldIntoView(target), delay)
      );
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

    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== modalId) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !containerRef.current) return;
      const focusables = Array.from(
        containerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) return;
      const firstEl = focusables[0];
      const lastEl = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      container?.removeEventListener('focusin', handleFocusIn);
      focusTimers.forEach((t) => window.clearTimeout(t));
      vv?.removeEventListener('resize', syncVisualViewport);
      vv?.removeEventListener('scroll', syncVisualViewport);
      backdrop?.style.removeProperty('--lumen-vv-top');
      backdrop?.style.removeProperty('--lumen-vv-height');
      const idx = modalStack.indexOf(modalId);
      if (idx >= 0) modalStack.splice(idx, 1);
      unlockBodyScroll();
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, [open]);

  return containerRef;
}
