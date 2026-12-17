import { useEffect, type RefObject } from 'react';
import { pushLayer } from './openLayers';

/** The controls Tab can reach inside a dialog: links, enabled form controls and anything with a tab index other than -1. */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** The dialog's tabbable controls: none in an inert frame, and none hidden at this width or in a closed section (Tab never reaches those, so it would walk out past them). */
function focusableIn(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => !el.closest('[inert]') && (el.checkVisibility?.() ?? true));
}

/**
 * CIV-6113: a modal dialog's focus. While open, focus moves to the dialog's first control (the dialog itself when it
 * has none) and Tab stays inside, cycling between the first and last control; on close, focus returns to whatever
 * opened it, or stays where the browser puts it (the page) when that control is gone. Escape stays with each
 * dialog's own handler (`useEscapeKey`), so this only owns Tab and the move in and out.
 */
export function useDialogFocus(containerRef: RefObject<HTMLElement | null>, open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;
    const layer = pushLayer('focus');
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (focusableIn(container)[0] ?? container).focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !layer.isTop()) return;
      const items = focusableIn(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const active = document.activeElement;
      const inside = active instanceof Node && container.contains(active);
      if (event.shiftKey) {
        // The container itself counts as the first stop: it holds focus when the dialog has no control yet or
        // after a click on its padding, and Shift+Tab from there must wrap, not step behind the dialog.
        if (!inside || active === items[0] || active === container) {
          event.preventDefault();
          items[items.length - 1].focus();
        }
      } else if (!inside || active === items[items.length - 1]) {
        event.preventDefault();
        items[0].focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      layer.remove();
      if (trigger && document.contains(trigger)) trigger.focus();
    };
  }, [open, containerRef]);
}
