import { useId, useState, type ReactNode } from 'react';

/**
 * CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a name with a dotted
 * underline and its explanation, shown at once on hover, keyboard focus or tap. A browser `title` waits a second, never
 * opens by keyboard or touch, and looked like nothing. The only dotted explanation in the app: guard hintLabel-6074.
 * Inside a table cell or a footnote (copies item 8) the click stays here, so a clickable row does not navigate instead;
 * `align="right"` hangs the box from the figure's right edge, for a right-aligned figure column.
 */
export default function HintLabel({ hint, children, align = 'left' }: { hint: string; children: ReactNode; /** Which edge the box hangs from; right for a figure at a table's right side. */ align?: 'left' | 'right' }) {
  const id = useId();
  const [open, setOpen] = useState(false);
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
        <span id={id} role="tooltip" className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full z-20 mt-1 block w-56 max-w-[70vw] rounded-md border border-[var(--border-primary)] bg-[var(--bg-header)] px-3 py-2 text-xs font-normal leading-5 text-[var(--text-primary)]`}>
          {hint}
        </span>
      )}
    </span>
  );
}
