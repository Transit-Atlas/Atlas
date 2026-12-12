import type { ComponentProps, ReactNode } from 'react';
import Pill from './Pill';

/** The row every Live page puts its switchers in: one gap between groups wherever it appears. */
export const PILL_ROW = 'flex flex-wrap items-center gap-x-6 gap-y-2';

/**
 * One switcher: a group of segment pills, one selected. The only switcher style on the Live pages (top bar, route and agency
 * pages, views, direction, time of day). Values are strings or numbers (a direction id), and onChange gets the value back in
 * the same type. `tone="outline"` leaves unselected pills outlined, not grey-filled. `outlined` draws the group inside one rounded outline, as the map's Night and Frequent Service filter rows do.
 */
export default function PillGroup<T extends string | number = string>({ label, options, value, onChange, outlined = false, tone }: { label: string; options: ReadonlyArray<readonly [T, ReactNode]>; value: T; onChange: (v: T) => void; outlined?: boolean; tone?: ComponentProps<typeof Pill>['tone'] }) {
  return (
    <div className={outlined ? 'flex items-center gap-1 rounded-full border border-[var(--border-primary)] p-0.5' : 'flex flex-wrap gap-1.5'} role="group" aria-label={label}>
      {options.map(([k, text]) => <Pill key={String(k)} size="segment" tone={tone} selected={value === k} onClick={() => onChange(k)}>{text}</Pill>)}
    </div>
  );
}
