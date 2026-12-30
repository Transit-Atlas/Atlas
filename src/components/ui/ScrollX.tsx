import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** Boxes that scroll sideways together, each with the place the group last put it at (undefined once someone moves it). */
export type ScrollGroup = Map<HTMLElement, number | undefined>;

/**
 * CIV-7916 (Ryan, 2026-12-29): one group for all the boxes on a page that must stay at the same place, passed to each as `together`.
 */
export const useScrollGroup = (): ScrollGroup => useState<ScrollGroup>(() => new Map())[0];

/**
 * Puts the group's other boxes where `moved` is. A box the group itself just moved is left out: its late event would pull the one still being swiped
 * back to where it was, and stop it short on a phone.
 */
function scrollTogether(group: ScrollGroup, moved: HTMLElement): void {
  const put = group.get(moved);
  if (put != null && Math.abs(moved.scrollLeft - put) < 1) return;
  group.set(moved, undefined);
  for (const box of group.keys()) {
    if (box === moved) continue;
    if (Math.abs(box.scrollLeft - moved.scrollLeft) >= 1) box.scrollLeft = moved.scrollLeft;
    group.set(box, box.scrollLeft);
  }
}

/**
 * A box that scrolls sideways when its content (a wide table) is wider than it, with a fade at its right edge while
 * more is to the right, as the route card fades at its bottom (#1188: phone tables looked cut off). `data-moved` says it is
 * scrolled away from its start, for a pinned column's own fade (DataTable, CIV-7916).
 */
export default function ScrollX({ className = '', scrollClassName = 'overflow-x-auto', fadeFrom = 'from-[var(--bg-app)]', hideScrollbar = false, together, children }: {
  className?: string;
  /** The scrolling box's own classes: a plain sideways scroll by default, or a pill row's PILL_SCROLL_ROW (CIV-3320). */
  scrollClassName?: string;
  /** The fade's colour, matching what the box sits on: the page by default, a card's panel colour inside a card. */
  fadeFrom?: string;
  /** No scrollbar under the row (a pill row): the fade shows there is more. */
  hideScrollbar?: boolean;
  /** The boxes this one scrolls with (useScrollGroup). */
  together?: ScrollGroup;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const [moved, setMoved] = useState(false);
  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setMore(el.scrollWidth - el.scrollLeft - el.clientWidth > 8);
    setMoved(el.scrollLeft > 0);
  }, []);
  useEffect(() => {
    const el = ref.current;
    check();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [check]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !together) return;
    together.set(el, undefined);
    return () => { together.delete(el); };
  }, [together]);
  // Content added after mount (a stop card's agency pills, as each agency loads) can leave the box's own size unchanged,
  // so the resize observer never fires: check again after every render (CIV-3320).
  useEffect(() => { check(); });
  return (
    <div data-moved={moved || undefined} className={`relative ${className}`}>
      <div ref={ref} onScroll={e => { check(); if (together) scrollTogether(together, e.currentTarget); }} className={scrollClassName} style={hideScrollbar ? { scrollbarWidth: 'none' } : undefined}>{children}</div>
      {more && <div data-scroll-fade aria-hidden="true" className={`pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l ${fadeFrom} to-transparent`} />}
    </div>
  );
}
