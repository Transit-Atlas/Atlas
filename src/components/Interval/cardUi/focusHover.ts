import type React from 'react';

/**
 * Keyboard focus shows a row on the map as hovering does (CIV-1053). Only focus the browser marks as
 * keyboard focus (:focus-visible), so a tap on a phone stays a tap.
 */
export function keyboardFocusHover(onHoverStart?: () => void, onHoverEnd?: () => void) {
  if (!onHoverStart || !onHoverEnd) return {};
  return {
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      let keyboard = false;
      try { keyboard = e.currentTarget.matches(':focus-visible'); } catch { /* no :focus-visible support */ }
      if (keyboard) onHoverStart();
    },
    onBlur: onHoverEnd,
  };
}
