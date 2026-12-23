import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useEscapeKey } from '../../hooks/useEscapeKey';

/**
 * CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a name with a dotted
 * underline and its explanation, shown at once on hover, keyboard focus or tap. A browser `title` waits a second, never
 * opens by keyboard or touch, and looked like nothing. The only dotted explanation in the app: guard hintLabel-6074.
 * Inside a table cell or a footnote (copies item 8) the click stays here, so a clickable row does not navigate instead;
 * `align="right"` hangs the box from the figure's right edge, for a right-aligned figure column.
 */
/** The least room a hint box keeps from the page's edge, in px (CIV-6399). */
const HINT_EDGE_GAP = 8;
/** How long a box stays after the pointer leaves, so a slanted move from a short name reaches it, in ms (CIV-6829). */
const HINT_LEAVE_MS = 150;
/** Closes the box a pointer is just leaving, when it opens another: two never show at once. */
let closeLeaving: (() => void) | null = null;

/** The edges the box must stay between: the page's, or those of a box around it that cuts off what sticks out (CIV-6221). */
function visibleEdges(el: HTMLElement, page: { width: number; height: number }) {
  const edges = { left: 0, right: page.width, top: 0, bottom: page.height };
  const cutsOff = /auto|scroll|hidden|clip/;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(p);
    const box = p.getBoundingClientRect();
    if (cutsOff.test(overflowX)) { edges.left = Math.max(edges.left, box.left); edges.right = Math.min(edges.right, box.right); }
    if (cutsOff.test(overflowY)) { edges.top = Math.max(edges.top, box.top); edges.bottom = Math.min(edges.bottom, box.bottom); }
  }
  return { left: edges.left + HINT_EDGE_GAP, right: edges.right - HINT_EDGE_GAP, top: edges.top + HINT_EDGE_GAP, bottom: edges.bottom - HINT_EDGE_GAP };
}

export default function HintLabel({ hint, children, align = 'left' }: { hint: string; children: ReactNode; /** Which edge the box hangs from; right for a figure at a table's right side. */ align?: 'left' | 'right' }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  // CIV-6829: Escape closes the box however it was opened, before the card or panel it sits in.
  useEscapeKey(() => setOpen(false), open);
  const over = useRef(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stay = () => { clearTimeout(leaving.current); if (closeLeaving === close.current) closeLeaving = null; };
  const close = useRef(() => { clearTimeout(leaving.current); closeLeaving = null; setOpen(false); });
  useEffect(() => stay, []);
  const enter = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    over.current = true;
    stay();
    closeLeaving?.();
    setOpen(true);
  };
  const leave = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    over.current = false;
    closeLeaving = close.current;
    leaving.current = setTimeout(close.current, HINT_LEAVE_MS);
  };
  // CIV-6105: a name near its box's right edge (the last tile in a row) opens its explanation leftward, so it stays inside;
  // it wraps on its own lines even inside a name set on one line (a tile's name is whitespace-nowrap, which it would inherit).
  const tip = useRef<HTMLSpanElement>(null);
  const [alignRight, setAlignRight] = useState(false);
  // CIV-6399: whichever edge it hangs from, the box is then nudged back inside the page: a right-aligned hint at a phone's left
  // side (the Live agency page's Late column at 390px) opened 42px past the left edge, its text cut off. CIV-6221: and inside
  // the map's card, which cuts off anything past its own edges.
  const [shift, setShift] = useState(0);
  // CIV-6221: it opens above the name where the card has no room for it below. CIV-6750: where neither side has room for all of
  // it, it moves over the name by what would be cut off, so its first line is never lost.
  const [above, setAbove] = useState(false);
  const [drop, setDrop] = useState(0);
  useLayoutEffect(() => {
    if (!open || !tip.current) { setAlignRight(false); setShift(0); setAbove(false); setDrop(0); return; }
    const box = tip.current.parentElement?.closest('figure, section, main') ?? document.documentElement;
    const anchor = tip.current.parentElement!.getBoundingClientRect();
    setAlignRight(anchor.left + tip.current.offsetWidth > box.getBoundingClientRect().right);
  }, [open]);
  useLayoutEffect(() => {
    const el = tip.current;
    const { clientWidth: width, clientHeight: height } = document.documentElement;
    if (!open || !el || !width) return;
    // Measured where it hangs on its own, without the last nudge.
    const before = el.style.transform;
    el.style.transform = '';
    const { left, right, height: tall } = el.getBoundingClientRect();
    el.style.transform = before;
    const edges = visibleEdges(el, { width, height });
    const name = el.parentElement!.getBoundingClientRect();
    const roomAbove = name.top - edges.top;
    const roomBelow = edges.bottom - name.bottom;
    // The box's height counts its gap to the name.
    const opensAbove = roomBelow < tall && roomAbove > roomBelow;
    setAbove(opensAbove);
    const cut = Math.max(0, tall - (opensAbove ? roomAbove : roomBelow) - HINT_EDGE_GAP);
    setDrop(opensAbove ? cut : -cut);
    setShift(left < edges.left ? edges.left - left : right > edges.right ? Math.max(edges.left - left, edges.right - right) : 0);
  }, [open, alignRight]);
  return (
    <span className="relative inline-block" onPointerEnter={enter} onPointerLeave={leave}>
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        // A press on the box takes the focus from the name; the pointer is still on it, so it stays (CIV-6829).
        onBlur={() => { if (!over.current) setOpen(false); }}
        onClick={e => { e.stopPropagation(); setOpen(true); }}
        className="cursor-help rounded-sm border-0 bg-transparent p-0 text-left font-[inherit] text-inherit underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {children}
      </button>
      {open && (
        // CIV-6750: the gap to the name is the box's own padding, so a pointer moving onto the box never leaves the name and
        // closes it. CIV-6829: a click on the box goes to what is under it, so a table row still opens its page.
        <span ref={tip} id={id} role="tooltip" style={shift || drop ? { transform: `translate(${shift}px, ${drop}px)` } : undefined} className={`absolute ${align === 'right' || alignRight ? 'right-0' : 'left-0'} ${above ? 'bottom-full pb-1' : 'top-full pt-1'} z-20 block w-56 max-w-[calc(100vw-2rem)] whitespace-normal break-words`}>
          <span className="block rounded-md border border-[var(--border-primary)] bg-[var(--bg-header)] px-3 py-2 text-xs font-normal leading-5 text-[var(--text-primary)]">
            {hint}
          </span>
        </span>
      )}
    </span>
  );
}
