import { useEffect, useRef } from 'react';
import { pushLayer } from './openLayers';

/**
 * CIV-5625: Escape calls onClose while enabled (a window keydown listener), the copy each panel and dialog had of its own.
 * The latest onClose is called, so a new function each render doesn't re-add the listener.
 * CIV-6113: one press closes one thing, the last opened (openLayers). The listener runs in the capture phase and stops the
 * event there, so the map's own Escape, which clears the open card, never sees a press that closed something over it.
 */
export function useEscapeKey(onClose: () => void, enabled = true): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!enabled) return;
    const layer = pushLayer('escape');
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !layer.isTop()) return;
      e.preventDefault();
      // Immediate: closing this one makes the next the top, and its listener is on the same window.
      e.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); layer.remove(); };
  }, [enabled]);
}
