import { useId, useState } from 'react';

/**
 * CIV-6074 (Ryan, of "Engaged visits" and its dotted underline: "Hovering over this shows me nothing"): a name with a dotted
 * underline and its explanation, shown at once on hover, keyboard focus or tap. A browser `title` waits a second, never
 * opens by keyboard or touch, and looked like nothing. The only dotted explanation in the app: guard hintLabel-6074.
 */
export default function HintLabel({ hint, children }: { hint: string; children: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block" onPointerEnter={e => { if (e.pointerType !== 'touch') setOpen(true); }} onPointerLeave={e => { if (e.pointerType !== 'touch') setOpen(false); }}>
      <button
        type="button"
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
        className="cursor-help rounded-sm border-0 bg-transparent p-0 text-left font-[inherit] text-inherit underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
      >
        {children}
      </button>
      {open && (
        <span id={id} role="tooltip" className="absolute left-0 top-full z-20 mt-1 block w-56 max-w-[70vw] rounded-md border border-[var(--border-primary)] bg-[var(--bg-header)] px-3 py-2 text-xs font-normal leading-5 text-[var(--text-primary)]">
          {hint}
        </span>
      )}
    </span>
  );
}
