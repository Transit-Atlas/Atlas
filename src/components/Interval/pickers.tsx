import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { CARD_SECTION, TRANSITION_BASE } from '../../styles';
import Pill from '../ui/Pill';
import { PillLabelValue } from '../ui/PillCount';
import Reveal from '../ui/Reveal';
import LegendItem from '../ui/LegendItem';
import { HEADWAY_TIERS, getTierColor } from '../../../shared/colors';
import { headwayFilterLabel } from '../../utils/headwayText';
import { useColorMode } from '../../hooks/useColorMode';
import { DAY_TYPES, type DayType } from '../../../shared/dayTypes';
import { PERIOD_KEYS, PERIOD_LABELS, type PeriodKey, type TimePeriod } from '../../hooks/useIntervalStats';
import { formatPeriodRange } from '../../../shared/config';
import { NOW_PERIOD_HINT, NOW_PERIOD_LABEL, TIME_LABEL, nowPeriodChipLabel } from '../../../shared/noticeCopy';
import { NOW_PERIOD, useNowRowPeriod, type NowClock, type NowPeriodChoice } from '../../utils/nowPeriod';

/**
 * The frequency, day and time pickers every filter surface uses (the Frequency / Day / Time dropdowns, the phone filter panel,
 * Settings and the Compare side picker), so the same choice has the same labels, colours and order everywhere.
 */

/** The text of a frequency choice: the short map-key wording ("≤10 min"), the same on every surface. No limit reads "All" everywhere. */
export const frequencyOptionLabel = (max: number) => headwayFilterLabel(max);

/** The dot colour of a frequency choice (grey for "All"). */
export function tierDotColor(max: number, colorMode: 'default' | 'friendly'): string {
  return isFinite(max) ? getTierColor(String(max), colorMode) : 'var(--text-dim)';
}

/** Every frequency choice with its label and dot colour, for pickers that draw their own rows (the dropdown list). */
export function useFrequencyOptions() {
  const colorMode = useColorMode();
  return HEADWAY_TIERS.map(({ max, label }) => ({ max, key: label, label: frequencyOptionLabel(max), color: tierDotColor(max, colorMode) }));
}

/** A heading above a picker: one style on every surface. `className` is for the surface's own padding. */
export function PickerSection({ title, className = '', children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <div className={className}>
      <p className={`mb-1.5 ${CARD_SECTION}`}>{title}</p>
      {children}
    </div>
  );
}

export function FrequencyPicker({ value, onChange }: { value: number; onChange: (max: number) => void }) {
  const options = useFrequencyOptions();
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(o => (
        <Pill size="segment" key={o.key} onClick={() => onChange(o.max)} selected={value === o.max}>
          <LegendItem color={o.color}>{o.label}</LegendItem>
        </Pill>
      ))}
    </div>
  );
}

/** Weekday, Saturday, Sunday. `fill` stretches the buttons across the row. */
export function DayPicker({ value, onChange, fill = false }: { value: DayType; onChange: (day: DayType) => void; fill?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      {DAY_TYPES.map(d => (
        <Pill size="segment" key={d} className={fill ? 'flex-1' : ''} onClick={() => onChange(d)} selected={value === d}>
          {d}
        </Pill>
      ))}
    </div>
  );
}

/** A time period's row in a Time dropdown: its name and its hours, the same in the main map's chip and Studio's (CIV-1925). */
function PeriodChoice({ period }: { period: PeriodKey }) {
  return (
    <span className="flex w-full items-center justify-between gap-3">
      <span className="whitespace-nowrap">{PERIOD_LABELS[period]}</span>
      <span className="text-xs opacity-70 shrink-0 whitespace-nowrap">{formatPeriodRange(period)}</span>
    </span>
  );
}

/** CIV-7422: the part of the day picking Now gives, read from the clock here so no menu can pass the picked one; nothing with no clock. */
function NowPeriodName({ clock, className }: { clock: NowClock; className: string }) {
  const period = useNowRowPeriod(clock);
  return period === 'all' ? null : <span className={`${className} opacity-70 whitespace-nowrap`}>{PERIOD_LABELS[period]}</span>;
}

/** CIV-4422: the Now row in a Time dropdown: "Now", with the period it is now where the other rows show their hours. */
function NowPeriodRow({ clock }: { clock: NowClock }) {
  return (
    <span className="flex w-full items-center justify-between gap-3">
      <span className="whitespace-nowrap">{NOW_PERIOD_LABEL}</span>
      <NowPeriodName clock={clock} className="text-xs shrink-0" />
    </span>
  );
}

/** CIV-4422: a Time chip's label: "Now · Midday" while on Now, else "Time" (the map's chip, Compare's, Studio's). */
export function timeChipLabel(nowActive: boolean, period: TimePeriod): string {
  return nowActive && period !== 'all' ? nowPeriodChipLabel(PERIOD_LABELS[period]) : TIME_LABEL;
}

/** CIV-6136: the part of the day someone picked themselves, for the Time chip's value ("Time · Evening"); on Now the label has it. */
export function timeChipValue(nowActive: boolean, period: TimePeriod): string | undefined {
  return nowActive || period === 'all' ? undefined : PERIOD_LABELS[period];
}

/** CIV-5798: the Time chip as shown: "Now" in the chip's weight, the period name light (PillLabelValue); else "Time". */
export function timeChipContent(nowActive: boolean, period: TimePeriod): ReactNode {
  return nowActive && period !== 'all' ? <PillLabelValue label={NOW_PERIOD_LABEL} value={PERIOD_LABELS[period]} /> : TIME_LABEL;
}

/** CIV-4422: Now's line in a Time menu; CIV-4570: directly under the Now option, only while Now is hovered or picked. */
export function NowPeriodHint({ className = '' }: { className?: string }) {
  return <p className={`text-xs text-[var(--text-muted)] ${className}`}>{NOW_PERIOD_HINT}</p>;
}

/**
 * CIV-4508: the one list of choices every Time picker reads (the map's chip and phone pills, History's, both Compare maps',
 * Studio's menus, Live's Explore): Now first when the picker offers it (`nowClock`, the clock it reads), then each period.
 * Each is [key, its dropdown row (the period's hours, or Now's period), its plain name]; StudioMenu takes the list as is.
 */
export function periodChoices(keys: readonly PeriodKey[], nowClock?: NowClock) {
  return [
    ...(nowClock ? [[NOW_PERIOD, <NowPeriodRow key={NOW_PERIOD} clock={nowClock} />, NOW_PERIOD_LABEL] as const] : []),
    ...keys.map(k => [k, <PeriodChoice key={k} period={k} />, PERIOD_LABELS[k]] as const),
  ];
}

/**
 * The time periods. There is no All day (CIV-239). `withHours` adds each period's hours after its name, as the desktop
 * Time menu shows them (CIV-3796: the phone showed "Late" with no hours).
 */
/** CIV-4920: how long Now's hint waits after the pointer leaves before it shuts. */
export const NOW_HINT_SHUT_DELAY_MS = 120;

export function PeriodPicker({ value, onChange, withHours = false, now }: { value: TimePeriod; onChange: (period: TimePeriod) => void; withHours?: boolean; now?: NowPeriodChoice }) {
  const [nowPointed, setNowPointed] = useState(false);
  // CIV-4920: leaving Now waits a moment before the hint shuts, so the pointer can cross the gap onto the hint (which
  // keeps it open) without the pills below jumping.
  const shutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keep = () => { if (shutTimer.current) clearTimeout(shutTimer.current); shutTimer.current = null; setNowPointed(true); };
  const release = () => { if (shutTimer.current) clearTimeout(shutTimer.current); shutTimer.current = setTimeout(() => setNowPointed(false), NOW_HINT_SHUT_DELAY_MS); };
  useEffect(() => () => { if (shutTimer.current) clearTimeout(shutTimer.current); }, []);
  const point = { onMouseEnter: keep, onMouseLeave: release, onFocus: keep, onBlur: release };
  return (
    <>
    <div className="flex flex-wrap gap-1">
      {periodChoices(PERIOD_KEYS, now?.clock).map(([key, , name]) => {
        // CIV-4422: Now first, with the period it is now where the others show their hours.
        const isNow = key === NOW_PERIOD;
        const extra = withHours && !isNow ? formatPeriodRange(key as PeriodKey) : null;
        const pill = (
          <Pill size="segment" key={key} onClick={isNow ? now!.pick : () => onChange(key as PeriodKey)} selected={isNow ? !!now?.active : !now?.active && value === key} disabled={isNow ? !!now?.disabled : undefined} className={isNow && now?.disabled ? 'opacity-40' : ''} {...(isNow ? point : {})}>
            {name}
            {withHours && isNow && <NowPeriodName clock={now!.clock} className="ml-1 font-normal" />}
            {extra && <span className="ml-1 font-normal opacity-70 whitespace-nowrap">{extra}</span>}
          </Pill>
        );
        // CIV-4570: the hint takes a full line of its own right after Now, so it sits directly under the Now pill. CIV-4920:
        // it eases open and shut; while shut, -mt-1 takes back the row gap so the pills sit as if it weren't there.
        if (!isNow) return pill;
        const open = !!now?.active || nowPointed;
        return <Fragment key={key}>{pill}<div className={`basis-full transition-[margin] ${TRANSITION_BASE} motion-reduce:transition-none ${open ? '' : '-mt-1'}`.trim()} {...point}><Reveal open={open}><NowPeriodHint /></Reveal></div></Fragment>;
      })}
    </div>
    </>
  );
}
