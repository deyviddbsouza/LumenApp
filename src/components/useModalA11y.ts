import { useEffect, useRef } from 'react';

/**
 * Basic modal accessibility without a library:
 * - Escape closes the modal;
 * - focus moves to the first focusable field/button inside the dialog
 *   (attach the returned ref to the dialog container);
 * - focus returns to the element that opened the modal on close.
 */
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

    const container = containerRef.current;
    if (container) {
      const autofocus = container.querySelector<HTMLElement>(
        '[data-autofocus]'
      );
      const first = container.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])'
      );
      // Prefer a form field over the close (X) button when one exists.
      const field = container.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
      );
      (autofocus ?? field ?? first)?.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open]);

  return containerRef;
}
