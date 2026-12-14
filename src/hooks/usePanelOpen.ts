import { useEffect, useState } from 'react';
import { useEscapeKey } from './useEscapeKey';

/**
 * A dropdown panel's open state (CIV-4054: one copy for InfoPanel and FilterPanel): `visible` turns on the frame after the
 * panel opens, so its fade-in plays, and off as soon as it closes; while open, Escape calls `onClose` (the latest one).
 */
export function usePanelOpen(open: boolean, onClose: () => void): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (open) {
      const id = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(id);
    }
    setVisible(false);
  }, [open]);

  useEscapeKey(onClose, open);

  return visible;
}
