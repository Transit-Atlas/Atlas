import type { ReactNode } from 'react';
import { HOVER_TRANSITION } from '../../styles';

/**
 * CIV-4623 (Ryan, on the MCP link card's pill tabs: "How are these tabs lmfao"): one set of tabs, underlined at full text
 * size, for content that switches in place (a card's Permissions / Calls, the links table's kinds). A switcher that only
 * changes a figure (days, time of day) stays a PillGroup. Guard: sharedUiGuard ("hand-rolled tabs", "tabs drawn as pills").
 * CIV-4926 (Ryan: the Calls tab showed a focus box): a clicked tab draws no box; the keyboard's focus ring stays.
 */
export default function Tabs<T extends string>({ label, options, value, onChange, end }: {
  label: string; options: ReadonlyArray<readonly [T, ReactNode]>; value: T; onChange: (v: T) => void;
  /** CIV-4927: a note at the right end of the tab row (the MCP Users tabs' "Retention: Forever"). */
  end?: ReactNode;
}) {
  return (
    <div className="flex items-end gap-5 border-b border-[var(--border-primary)]">
    <div role="tablist" aria-label={label} className="flex gap-5">
      {options.map(([k, text]) => {
        const on = value === k;
        return (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(k)}
            onKeyDown={e => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              const i = options.findIndex(([o]) => o === k);
              const next = options[(i + (e.key === 'ArrowRight' ? 1 : options.length - 1)) % options.length][0];
              onChange(next);
              (e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[options.findIndex(([o]) => o === next)])?.focus();
            }}
            className={`-mb-px border-b-2 pb-2 text-sm font-bold ${HOVER_TRANSITION} outline-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${on ? 'border-[var(--accent)] text-[var(--text-primary)]' : 'border-transparent text-[var(--text-dim)] hover:text-[var(--text-primary)]'}`}
          >
            {text}
          </button>
        );
      })}
    </div>
    {end != null && <div className="ml-auto pb-2 text-sm text-[var(--text-dim)]">{end}</div>}
    </div>
  );
}
