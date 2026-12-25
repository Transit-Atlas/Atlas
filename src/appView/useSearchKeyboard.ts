import { useCallback, useEffect, useRef } from 'react';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { SEARCH_RESULTS_ATTR } from '../utils/searchRegion';

const IN_RESULTS = `[${SEARCH_RESULTS_ATTR}]`;
const FOCUSABLE = ['button:not([disabled])', '[href]', 'input', '[tabindex="0"]'];

interface SearchKeyboardOptions {
  boxRef: React.RefObject<HTMLDivElement | null>;
  inputRef: React.RefObject<HTMLInputElement | null>;
  query: string;
  searchFocused: boolean;
  setSearchFocused: (focused: boolean) => void;
  blurTimer: React.RefObject<ReturnType<typeof setTimeout> | undefined>;
}

/**
 * CIV-7391: the search box and its results as one place for the keyboard. Down arrow, or Tab past the box, moves into the
 * results, which stay open while keys keep focus in them. A mouse or touch press closes them as before.
 * Returns the box's blur handler: the results close a little later, so a click on one still lands.
 */
export function useSearchKeyboard({ boxRef, inputRef, query, searchFocused, setSearchFocused, blurTimer }: SearchKeyboardOptions) {
  const open = useRef(searchFocused);
  open.current = searchFocused;
  const byPointer = useRef(false);

  const closeLater = useCallback((left?: Element) => {
    clearTimeout(blurTimer.current);
    blurTimer.current = setTimeout(() => {
      if (!byPointer.current) {
        // Still in the results, or on the box's own X on the way to them: Tab goes there first, however long the next key takes.
        const at = document.activeElement;
        if (at?.closest(IN_RESULTS) || (at && boxRef.current?.contains(at))) return;
        // The focused result left the page ("Show more results", a recent search): back to the box, not closed.
        if (left && !left.isConnected && open.current) { inputRef.current?.focus(); return; }
      }
      setSearchFocused(false);
    }, 150);
  }, [blurTimer, boxRef, inputRef, setSearchFocused]);

  // Escape closes the results first, not the card behind them. The box keeps focus, and typing opens them again.
  useEscapeKey(() => {
    inputRef.current?.focus();
    clearTimeout(blurTimer.current);
    setSearchFocused(false);
  }, searchFocused);

  useEffect(() => {
    const pressed = () => { byPointer.current = true; };
    const typed = () => { byPointer.current = false; };
    window.addEventListener('pointerdown', pressed, true);
    window.addEventListener('mousedown', pressed, true);
    window.addEventListener('keydown', typed, true);
    return () => {
      window.removeEventListener('pointerdown', pressed, true);
      window.removeEventListener('mousedown', pressed, true);
      window.removeEventListener('keydown', typed, true);
    };
  }, []);

  useEffect(() => {
    if (!searchFocused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' && e.key !== 'ArrowDown') return;
      const target = e.target as Element;
      const first = document.querySelector<HTMLElement>(FOCUSABLE.map(s => `${IN_RESULTS} ${s}`).join());
      const inBox = Array.from(boxRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE.join()) ?? []);
      const last = inBox[inBox.length - 1];
      const into = e.key === 'ArrowDown' ? target === inputRef.current : !e.shiftKey && query !== '' && target === last;
      const back = e.key === 'Tab' && e.shiftKey && target === first;
      const to = into ? first : back ? last : null;
      if (!to) return;
      e.preventDefault();
      to.focus();
    };
    const onFocusIn = (e: FocusEvent) => { if ((e.target as Element).closest(IN_RESULTS)) clearTimeout(blurTimer.current); };
    const onFocusOut = (e: FocusEvent) => { const left = e.target as Element; if (left.closest(IN_RESULTS) || boxRef.current?.contains(left)) closeLater(left); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [searchFocused, query, boxRef, inputRef, blurTimer, closeLater]);

  return useCallback(() => closeLater(), [closeLater]);
}
