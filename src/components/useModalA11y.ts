import { useEffect, useRef } from 'react';

/**
 * Basic modal accessibility without a library:
 * - Escape closes the modal;
 * - focus moves to the first focusable field/button inside the dialog
 *   (attach the returned ref to the dialog container);
 * - Tab is trapped inside the dialog while it is open;
 * - background scroll is locked while any modal is open;
 * - focus returns to the element that opened the modal on close.
 */

// Modals can stack (e.g. confirm over a form): only the last one to
// close restores the page scroll.
let openModalCount = 0;
const modalStack: symbol[] = [];
let previousBodyOverflow = '';

function lockBodyScroll() {
  if (openModalCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  openModalCount += 1;
}

function unlockBodyScroll() {
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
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
    if (container) {
      const autofocus = container.querySelector<HTMLElement>(
        '[data-autofocus]'
      );
      const first = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      // Prefer a form field over the close (X) button when one exists.
      const field = container.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
      );
      (autofocus ?? field ?? first)?.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      // Only the topmost modal reacts (confirm over a form, etc.).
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
      const idx = modalStack.indexOf(modalId);
      if (idx >= 0) modalStack.splice(idx, 1);
      unlockBodyScroll();
      previouslyFocused?.focus();
    };
  }, [open]);

  return containerRef;
}
