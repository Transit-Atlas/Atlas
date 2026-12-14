import { useEffect, useRef } from 'react';

/**
 * CIV-5625: Escape calls onClose while enabled (a window keydown listener), the copy each panel and dialog had of its own.
 * The latest onClose is called, so a new function each render doesn't re-add the listener.
 */
export function useEscapeKey(onClose: () => void, enabled = true): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
