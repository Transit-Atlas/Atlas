import type { WheelEvent as ReactWheelEvent } from 'react';
import ModeTab from '../ModeTab';
import { Columns2, Lock, LockOpen } from 'lucide-react';
import { COMPARE_SIDE_GROUP, MAP_BADGE_COUNT, MAP_BADGE_LABEL } from '../../styles';
import RoundIconButton from '../ui/RoundIconButton';
import { FilterChips } from './FilterChips';
import { SideBadge } from '../ui/SideBadge';
import { DayPicker, FrequencyPicker, PeriodPicker, PickerSection } from './pickers';
import { compareSideHeading, type CompareSide } from '../../utils/compareSides';
import type { NowPeriodChoice } from '../../utils/nowPeriod';
import { countOf } from '../../../shared/overflowText';
import { DAY_LABEL, FREQUENCY_LABEL, TIME_LABEL, COMPARE_ARIA_LABEL, COMPARE_LABEL } from '../../../shared/noticeCopy';

export { SideBadge } from '../ui/SideBadge';

type SideNow = Pick<NowPeriodChoice, 'clock' | 'disabled'>;
const VIEWER_CLOCK: SideNow = { clock: {} };

/** CIV-4422: a compare side's Time offers Now, as the map's does; picking it makes the side follow the clock. `now`: the map's clock, and whether there is no agency's clock to read. */
function sideNowChoice(side: CompareSide, onChange: (side: CompareSide) => void, now: SideNow = VIEWER_CLOCK): NowPeriodChoice {
  return { active: !!side.followsNow, pick: () => onChange({ ...side, followsNow: true }), clock: now.clock, disabled: now.disabled };
}
export { defaultCompareSide, type CompareSide } from '../../utils/compareSides';

/** Frequency, day and time buttons for one compare side (the phone filter panel uses this for B). */
export function CompareSidePicker({ side, onChange, now }: { side: CompareSide; onChange: (side: CompareSide) => void; now?: SideNow }) {
  return (
    <div className="flex flex-col gap-3">
      <PickerSection title={FREQUENCY_LABEL}><FrequencyPicker value={side.maxHeadway} onChange={maxHeadway => onChange({ ...side, maxHeadway })} /></PickerSection>
      <PickerSection title={DAY_LABEL}><DayPicker value={side.day} onChange={day => onChange({ ...side, day })} /></PickerSection>
      <PickerSection title={TIME_LABEL}><PeriodPicker value={side.period} onChange={period => onChange({ ...side, period, followsNow: false })} now={sideNowChoice(side, onChange, now)} /></PickerSection>
    </div>
  );
}

/**
 * Top-bar app tab beside History and Live. Compare swaps the whole map for two synced maps, so it
 * sits with the other apps rather than with the filter chips. It toggles like the other app tabs:
 * pressed while comparing, and pressing it again goes back to the single map.
 */
export function CompareTab({ active, onStart, onExit }: { active: boolean; onStart: () => void; onExit: () => void }) {
  return (
    <ModeTab
      icon={<Columns2 className="h-3.5 w-3.5" aria-hidden="true" />}
      label={COMPARE_LABEL} ariaLabel={COMPARE_ARIA_LABEL}
      active={active}
      onClick={active ? onExit : onStart}
    />
  );
}

/** Phone version of the Compare tab: an item in the top bar's More menu, beside History and Live. */
export function CompareMenuItem({ active, onStart, onExit, onDone }: { active: boolean; onStart: () => void; onExit: () => void; onDone: () => void }) {
  return (
    <ModeTab
      variant="menu" icon={<Columns2 className="h-3.5 w-3.5" aria-hidden="true" />}
      label={COMPARE_LABEL} ariaLabel={COMPARE_ARIA_LABEL} active={active}
      onClick={() => { (active ? onExit : onStart)(); onDone(); }}
    />
  );
}

/** Text for the link button (title and screen-reader name); the pressed state says whether the maps are linked. */
export const COMPARE_LINK_LABEL = 'Link map views';

/** The icon for each state: one place to change it. The two shapes differ, so the state never rests on colour alone. */
const COMPARE_LINK_ICONS = { linked: Lock, unlinked: LockOpen };

/**
 * Sits on the divider between the two compare maps. Pressed (the default) means the maps are linked and
 * move together; not pressed, each map moves on its own. Same round icon button and selected look as
 * the other map toggles, at the app's icon button size (32px, CIV-844), with a halo so it reads on the divider.
 */
export function CompareLinkToggle({ linked, onChange }: { linked: boolean; onChange: (linked: boolean) => void }) {
  const Icon = linked ? COMPARE_LINK_ICONS.linked : COMPARE_LINK_ICONS.unlinked;
  return (
    <RoundIconButton
      pressed={linked}
      onClick={() => onChange(!linked)}
      aria-label={COMPARE_LINK_LABEL}
      title={COMPARE_LINK_LABEL}
      data-testid="compare-link-toggle"
      className={`h-8! w-8! border-2! ring-4 ring-[var(--bg-panel)] backdrop-blur-md ${linked ? '' : 'bg-[var(--bg-panel)]! border-[var(--border-primary)]!'}`}
    >
      <Icon className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
    </RoundIconButton>
  );
}

const NO_MODES = new Set<number>();
const NO_AGENCIES = new Set<string>();
const noop = () => {};

interface CompareSideBarProps {
  side: 'A' | 'B';
  settings: CompareSide;
  /** What the label reads, when it should lag the menus until the map has redrawn (CIV-1567). Defaults to `settings`. */
  labelSettings?: CompareSide;
  onChange: (settings: CompareSide) => void;
  /** Routes this map draws in view. */
  counts: { total: number } | null;
  /** The map's Now: its clock, and greyed out with no agency open, at the centre or in view. */
  now?: SideNow;
}

/**
 * The label pill catches pointer and touch events so dragging on it does not pan the map beneath it.
 * That also stops the wheel reaching the map, so hand it on: the same wheel event, replayed on the
 * map's canvas, zooms around the pointer as it would anywhere else on the map (#1070).
 */
function forwardWheelToMap(e: ReactWheelEvent<HTMLElement>) {
  const canvas = e.currentTarget.closest('[data-compare-side]')?.parentElement?.parentElement?.querySelector('canvas.maplibregl-canvas');
  canvas?.dispatchEvent(new WheelEvent('wheel', e.nativeEvent));
}

/**
 * Sits on each compare map, in one outline: the side's badge, its label (settings and route counts), then its
 * own Frequency, Day and Time menus (the same chips and menus as the main filter bar). All on one line when
 * the map's half has room; when it has not, the menus wrap to a second line inside the same outline, so it
 * is clear which map each control changes.
 */
export function CompareSideBar({ side, settings, labelSettings = settings, onChange, counts, now }: CompareSideBarProps) {
  return (
    <div className="flex flex-col items-center sm:items-end min-w-0 max-w-full" data-compare-side={side}>
      <div
        role="group"
        aria-label={`Filters for map ${side}`}
        className={`pointer-events-auto ${COMPARE_SIDE_GROUP} flex-wrap justify-center sm:justify-start max-w-[calc(100vw-2rem)] sm:max-w-full`}
      >
        <div onWheel={forwardWheelToMap} className="flex items-center gap-1.5 pl-1.5 pr-1 min-h-8 min-w-0 max-w-full">
          <SideBadge side={side} />
          <span className={`${MAP_BADGE_COUNT} whitespace-nowrap shrink-0`} data-testid={`compare-heading-${side}`}>{compareSideHeading(labelSettings)}</span>
          {counts && (
            <span className={`${MAP_BADGE_LABEL} whitespace-nowrap min-w-0 truncate`} data-testid={`compare-counts-${side}`}>
              <span className="hidden sm:inline">· </span>{countOf(counts.total, 'route')}
            </span>
          )}
        </div>
        <FilterChips
          variant="side"
          maxHeadway={settings.maxHeadway}
          setMaxHeadway={maxHeadway => onChange({ ...settings, maxHeadway })}
          day={settings.day}
          setDay={day => onChange({ ...settings, day })}
          period={settings.period}
          setPeriod={period => onChange({ ...settings, period, followsNow: false })}
          periodNow={sideNowChoice(settings, onChange, now)}
          selectedModes={NO_MODES}
          setSelectedModes={noop}
          agencies={[]}
          selectedAgencies={NO_AGENCIES}
          setSelectedAgencies={noop}
          bounds={null}
        />
      </div>
    </div>
  );
}
