import { useEffect, useRef } from 'react';

/**
 * CIV-5625: Escape calls onClose while enabled (a window keydown listener), the copy each panel and dialog had of its own.
 * The latest onClose is called, so a new function each render doesn't re-add the listener.
 * CIV-6113: the listener runs in the capture phase and stops the event there, so the Escape closes only this
 * dialog or panel: a plain bubble listener fires after the page's own Escape handlers (the map's selection
 * clearing, registered long before), and stopping propagation there could not undo them, so the card behind
 * a report form cleared on the same press.
 */
export function useEscapeKey(onClose: () => void, enabled = true): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled]);
}
