import { useEffect, type RefObject } from 'react';

/**
 * CIV-7391: focus was lost when a card opened, changed or closed. For keyboard users only, a card that opens while
 * nothing holds focus takes it, and one that closes hands it back to the last control still on the page. Mouse and
 * touch presses leave focus where the browser puts it.
 */

/** A closing card waits this long, so a card opening in its place takes focus first. */
export const CARD_FOCUS_RETURN_MS = 100;
/** Where focus goes when no earlier control is left: the map. */
const MAP_CANVAS = '.maplibregl-canvas';

let keyboard = false;
const recent: HTMLElement[] = [];

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => { keyboard = true; }, true);
  const pointed = () => { keyboard = false; };
  window.addEventListener('pointerdown', pointed, true);
  window.addEventListener('mousedown', pointed, true);
  window.addEventListener('focusin', event => {
    if (!(event.target instanceof HTMLElement)) return;
    recent.push(event.target);
    if (recent.length > 10) recent.shift();
  }, true);
}

function focusLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected || !!active.closest('[inert]');
}

function returnFocus(): void {
  // Not a text box: focusing the search box would open its results again.
  const back = [...recent].reverse().find(el => el.isConnected && !el.closest('[inert]') && el.tagName !== 'INPUT');
  (back ?? document.querySelector<HTMLElement>(MAP_CANVAS))?.focus();
}

/** `subject` names the card on screen, null when there is none. `ref` is its frame, with tabIndex -1. */
export function useCardFocus(ref: RefObject<HTMLElement | null>, subject: string | null): void {
  useEffect(() => {
    if (!subject) return;
    if (keyboard && focusLost()) ref.current?.focus();
    return () => {
      setTimeout(() => { if (keyboard && focusLost()) returnFocus(); }, CARD_FOCUS_RETURN_MS);
    };
  }, [ref, subject]);
}
