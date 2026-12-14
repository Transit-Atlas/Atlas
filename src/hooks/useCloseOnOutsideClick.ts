import { useEffect, type RefObject } from 'react';
import { isInCardLayer, isPanelToggle } from '../utils/cardLayer';

/**
 * Closes an open panel on a press outside it (letting the map and page behind take hovers and clicks), except a press in a
 * card's floating part (CIV-3807) or on the panel's own toggle button (CIV-5553: the button's click closes it instead, so the
 * press no longer closed it first and the click opened it again).
 */
export function useCloseOnOutsideClick(open: boolean, ref: RefObject<HTMLElement | null>, onClose: () => void, toggle: string) {
  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !isInCardLayer(e.target) && !isPanelToggle(e.target, toggle)) onClose();
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, onClose, ref, toggle]);
}
