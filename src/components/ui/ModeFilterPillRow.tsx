import type { ReactNode } from 'react';
import ModeFilterPill from './ModeFilterPill';
import ScrollX from './ScrollX';
import { PILL_SCROLL_ROW } from '../../styles';

/**
 * The row of mode filter pills under an agency card's heading (the map's agency card and History's agency view).
 * Picking the selected pill again clears the filter. Extra pills (the agency card's On-demand pill) go in `children`,
 * after the mode pills.
 */
export default function ModeFilterPillRow<K extends string>({ filters, selected, onSelect, scroll = false, children }: {
  /** `disabled` pills (CIV-6094) keep their place greyed, with no count; `reason` says why on hover and to screen readers. */
  filters: ReadonlyArray<{ key: K; label: string; count: number; disabled?: boolean; reason?: string }>;
  /** The selected mode, or null when none is (or another pill in `children` is). */
  selected: K | null;
  /** The new filter: the picked mode, or null when the selected one is picked again. */
  onSelect: (key: K | null) => void;
  /** One row that scrolls sideways, with a fade at the right edge while more pills are off to the side, instead of
   *  wrapping onto more rows (the stop card's agency pills, CIV-3320: Ryan picked one scrolling row over four rows). */
  scroll?: boolean;
  children?: ReactNode;
}) {
  const pills = (
    <>
      {filters.map(filter => {
        const on = selected === filter.key;
        return (
          <ModeFilterPill
            key={filter.key}
            onClick={() => onSelect(on ? null : filter.key)}
            selected={on}
            label={filter.label}
            count={filter.count}
            disabled={filter.disabled}
            reason={filter.reason}
          />
        );
      })}
      {children}
    </>
  );
  if (scroll) return <ScrollX className="mt-2" scrollClassName={PILL_SCROLL_ROW} fadeFrom="from-[var(--bg-panel)]" hideScrollbar>{pills}</ScrollX>;
  return <div className="flex flex-wrap gap-1.5 mt-2">{pills}</div>;
}
