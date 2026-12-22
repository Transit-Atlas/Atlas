import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a name with a dotted
 * underline and its explanation, shown at once on hover, keyboard focus or tap. A browser `title` waits a second, never
 * opens by keyboard or touch, and looked like nothing. The only dotted explanation in the app: guard hintLabel-6074.
 * Inside a table cell or a footnote (copies item 8) the click stays here, so a clickable row does not navigate instead;
 * `align="right"` hangs the box from the figure's right edge, for a right-aligned figure column.
 */
/** The least room a hint box keeps from the page's edge, in px (CIV-6399). */
const HINT_EDGE_GAP = 8;

/** The left and right edges the box must stay between: the page's, or those of a box around it that cuts off what sticks out (CIV-6221). */
function visibleEdges(el: HTMLElement, page: number): { left: number; right: number } {
  let left = 0;
  let right = page;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (!/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) continue;
    const box = p.getBoundingClientRect();
    left = Math.max(left, box.left);
    right = Math.min(right, box.right);
  }
  return { left: left + HINT_EDGE_GAP, right: right - HINT_EDGE_GAP };
}

export default function HintLabel({ hint, children, align = 'left' }: { hint: string; children: ReactNode; /** Which edge the box hangs from; right for a figure at a table's right side. */ align?: 'left' | 'right' }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // CIV-6105: a name near its box's right edge (the last tile in a row) opens its explanation leftward, so it stays inside;
  // it wraps on its own lines even inside a name set on one line (a tile's name is whitespace-nowrap, which it would inherit).
  const tip = useRef<HTMLSpanElement>(null);
  const [alignRight, setAlignRight] = useState(false);
  // CIV-6399: whichever edge it hangs from, the box is then nudged back inside the page: a right-aligned hint at a phone's left
  // side (the Live agency page's Late column at 390px) opened 42px past the left edge, its text cut off. CIV-6221: and inside
  // the map's card, which cuts off anything past its own edges.
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open || !tip.current) { setAlignRight(false); setShift(0); return; }
    const box = tip.current.parentElement?.closest('figure, section, main') ?? document.documentElement;
    const anchor = tip.current.parentElement!.getBoundingClientRect();
    setAlignRight(anchor.left + tip.current.offsetWidth > box.getBoundingClientRect().right);
  }, [open]);
  useLayoutEffect(() => {
    const el = tip.current;
    const page = document.documentElement.clientWidth;
    if (!open || !el || !page) return;
    // Measured where it hangs on its own, without the last nudge.
    const before = el.style.transform;
    el.style.transform = '';
    const { left, right } = el.getBoundingClientRect();
    el.style.transform = before;
    const edges = visibleEdges(el, page);
    setShift(left < edges.left ? edges.left - left : right > edges.right ? Math.max(edges.left - left, edges.right - right) : 0);
  }, [open, alignRight]);
  return (
    <span className="relative inline-block" onPointerEnter={e => { if (e.pointerType !== 'touch') setOpen(true); }} onPointerLeave={e => { if (e.pointerType !== 'touch') setOpen(false); }}>
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={e => { e.stopPropagation(); setOpen(true); }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
        className="cursor-help rounded-sm border-0 bg-transparent p-0 text-left font-[inherit] text-inherit underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {children}
      </button>
      {open && (
        <span ref={tip} id={id} role="tooltip" style={shift ? { transform: `translateX(${shift}px)` } : undefined} className={`absolute ${align === 'right' || alignRight ? 'right-0' : 'left-0'} top-full z-20 mt-1 block w-56 max-w-[calc(100vw-2rem)] whitespace-normal break-words rounded-md border border-[var(--border-primary)] bg-[var(--bg-header)] px-3 py-2 text-xs font-normal leading-5 text-[var(--text-primary)]`}>
          {hint}
        </span>
      )}
    </span>
  );
}
