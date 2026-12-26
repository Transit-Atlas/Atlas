import React, { useState, useRef, useEffect, useMemo } from 'react';
import { withoutLongEnded } from '../../../shared/feedAvailability';
import { CARD_SECTION, COMPARE_GROUP, CURSOR_ARROW, FLOATING_CARD, PANEL_ENTER_TOP, TOP_BAR_OUTLINE } from '../../styles';
import { MORE_FILTERS_PANEL_SLOT } from '../../mapOverlayLayout';
import { AgencyRegionSection } from '../ui/AgencyList';
import Pill from '../ui/Pill';
import PillGroup from '../ui/PillGroup';
import type { Agency } from '../../App';
import { PERIOD_KEYS, PERIOD_LABELS } from '../../hooks/useIntervalStats';
import type { TimePeriod, ViewportBounds } from '../../hooks/useIntervalStats';
import { FEATURES } from '../../../shared/config';
import { COMPACT_TOP_BAR_QUERY } from '../ModeTabLabel';
import { FOLD_OUTLINE_OPEN, FOLD_OUTLINE_SHUT, ModeCollapse } from '../ModeTransition';
import { useMediaQuery, PHONE_MEDIA_QUERY } from '../../hooks/useMediaQuery';
import { agencyNames } from '../../../shared/agencyName';
import { countOf } from '../../../shared/overflowText';
import { agencyGroupName, groupAgencies, groupHome } from '../../../shared/agencyGroups';
import { bboxInViewport } from '../../utils/agencySearch';
import { searchFinds } from '../../../shared/searchFold';
import { filterModeOptions, modeLabel, ON_DEMAND_MODE } from '../../../shared/modes';
import { modesForView } from '../../../shared/viewLayers';
import { DAY_TYPES, type DayType } from '../../../shared/dayTypes';
import { CONNECTION_WINDOWS } from '../../../shared/connections';
import { FREQUENT_GRADES, FREQUENT_WINDOW_LABELS, type FrequentServiceFrequency, type FrequentServiceWindow } from '../../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE, NIGHT_GRADES, type NightServiceFrequency } from '../../../shared/nightService';
import { useColorMode } from '../../hooks/useColorMode';
import ArrowLink from '../ui/ArrowLink';
import LegendItem from '../ui/LegendItem';
import { DayPicker, FrequencyPicker, NowPeriodHint, PeriodPicker, PickerSection, periodChoices, timeChipContent, timeChipValue, useFrequencyOptions } from './pickers';
import { NOW_PERIOD } from '../../utils/nowPeriod';
import type { MapFilterControls } from './mapFilterControls';
import { SideBadge } from '../ui/SideBadge';
import PanelEmpty from '../ui/PanelEmpty';
import AgencyName from '../ui/AgencyName';
import { capitalizeFirst, headwayAmount, headwayOrBetter } from '../../utils/headwayText';
import { SHOW_ALL_ROUTES, SEARCH_ANY_PLACEHOLDER, DAY_LABEL, MORE_FILTERS_LABEL, FREQUENCY_LABEL, MODE_LABEL, NO_AGENCIES_IN_VIEW, TIME_LABEL, nowPeriodChipLabel, ON_DEMAND_PARTIAL_COVERAGE, OTHER_REGION_LABEL, AGENCIES_FILTER_LABEL, FILTERS_BOTH_MAPS_LABEL, OVERNIGHT_FREQUENCY_LABEL, SELECT_ALL_LABEL, SELECT_NONE_LABEL, SIDE_LABEL, CONNECTION_ARRIVING_LABEL, CONNECTION_LEAVING_LABEL, TIME_WINDOW_LABEL, WAIT_LABEL, WALK_LABEL } from '../../../shared/noticeCopy';
import { metresText } from '../../../shared/unitText';
import SearchBox from '../ui/SearchBox';
import { topBarChipClass } from '../ui/topBarChip';
import { CHIP_PANEL, ChipDot, ChipMenu, ChipOptions, ChipValues, chipRowClass, useChipRow } from './ChipMenu';


interface FilterChipsProps extends MapFilterControls {
  /** The agencies the map can draw (AgenciesChip). */
  mapAgencies?: Agency[];
  researchMode?: boolean;
  researchDays?: DayType[];
  setResearchDays?: (days: DayType[]) => void;
  researchFrequency?: FrequentServiceFrequency;
  setResearchFrequency?: (frequency: FrequentServiceFrequency) => void;
  researchWindow?: FrequentServiceWindow;
  setResearchWindow?: (window: FrequentServiceWindow) => void;
  nightServiceMode?: boolean;
  nightServiceFrequency?: NightServiceFrequency;
  setNightServiceFrequency?: (frequency: NightServiceFrequency) => void;
  /**
   * Compare mode. 'shared': only the filters both maps share (Mode and Agencies), labelled as
   * such. 'side': only Frequency, Day and Time, for one map's own controls. Same chips and menus
   * as the full bar either way. 'history': Frequency and Time, with the map's own Time menu (CIV-389,
   * CIV-392; no "All day" since CIV-1097), and the Day chip only behind the beta day picker flag (CIV-1425);
   * without it History is weekday only. 'studio': Frequency, Day, Time and Mode, no Agencies, for Studio's map with no
   * page open (CIV-2940, #1814; Ryan: "no need for the agency toggle", "We could have mode too"). 'page': a Studio page
   * (Live, Fleet, Schedules) has its own chips, so every chip here is folded away (CIV-5733).
   */
  variant?: 'full' | 'shared' | 'side' | 'history' | 'studio' | 'page';
  /** History's Day chip (CIV-1646): the flag, and the open agency having weekend values; defaults to the flag. */
  historyDayPicker?: boolean;
  /** The connections top bar (CIV-1353, local only): replaces the filters while set. */
  connectionsBar?: ConnectionsBarControls | null;

}

/** The connections top bar's choices (CIV-1353). Day is the bar's own day/setDay. */
export interface ConnectionsBarControls {
  wait: number;
  setWait: (minutes: number) => void;
  distance: number;
  setDistance: (meters: number) => void;
  /** The distances offered: the bar's choices this route's data was built for. */
  distances: readonly number[];
  side: 'after' | 'before';
  setSide: (side: 'after' | 'before') => void;
  /** The picked route's trips, grouped by direction; empty until a route with connection data is picked. */
  trips: Array<[string, Array<{ id: string; label: string }>]>;
  tripId: string | null;
  setTripId: (id: string) => void;
}

/** The bar's two sides (CIV-1766); the bar is dev-only (FEATURES.connectionsBar). */
const CONNECTION_SIDE_LABELS = [['after', CONNECTION_ARRIVING_LABEL], ['before', CONNECTION_LEAVING_LABEL]] as const;

/** A chip's "filter is on" dot, the chips' own (ChipMenu). */
const Dot = ChipDot;

const MODES = filterModeOptions(FEATURES.onDemand);


type ChipId = 'frequency' | 'day' | 'period' | 'mode' | 'agencies' | 'compact' | 'trip';

const PANEL = CHIP_PANEL;
const rowBtn = chipRowClass;

interface AgenciesPanelProps {
  agencies: Agency[];
  selectedAgencies: Set<string>;
  setSelectedAgencies: React.Dispatch<React.SetStateAction<Set<string>>>;
  bounds: ViewportBounds | null;
  agencyQuery: string;
  setAgencyQuery: (q: string) => void;
  agencySearchRef: React.RefObject<HTMLInputElement | null>;
  /** CIV-5718 (Ryan, 2026-12-14: "like in normal map except you can only select one"): one agency at a time (Studio Live). */
  single?: boolean;
}

export function applyAgencyBulkSelection(current: Set<string>, allSlugs: string[], enabled: boolean): Set<string> {
  if (enabled) return new Set(allSlugs);
  const next = new Set(current);
  allSlugs.forEach(s => next.delete(s));
  return next;
}

function AgenciesPanel({ agencies, selectedAgencies, setSelectedAgencies, bounds, agencyQuery, setAgencyQuery, agencySearchRef, single = false }: AgenciesPanelProps) {
  const [showAll, setShowAll] = useState(false);
  // Single-select opens with its one agency in sight (Spokane sits below Ontario's).
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (single) listRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [single]);

  // Build deduplicated groups, tagging each with whether it overlaps the current viewport
  const allGroups = useMemo(() => {
    // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds (MTA New York, exo) are one row under its
    // name and its home feed's place, wherever its members are.
    return groupAgencies(agencies).map(group => {
      const home = groupHome(group);
      return {
        name: agencyGroupName(group, a => a.name),
        slugs: group.members.map(m => m.slug),
        region: home.region ?? OTHER_REGION_LABEL,
        loaded: group.members.some(m => bboxInViewport(m, bounds)),
        cities: home.cities,
        fullNames: group.members.flatMap(m => m.fullNames ?? []),
        displayArea: home.displayArea,
        nameQualifier: group.parent ? undefined : home.nameQualifier,
      };
    });
  }, [agencies, bounds]);

  const byRegion = useMemo(() => {
    // Single-select lists every agency it offers (Studio Live's few), never only those in view.
    const source = (showAll || agencyQuery.trim() || single) ? allGroups : allGroups.filter(g => g.loaded);
    const filtered = source.filter(g => searchFinds(agencyQuery, [g.name, g.region, ...g.fullNames, ...(g.cities ?? [])]));
    const map = new Map<string, typeof allGroups>();
    for (const g of filtered) {
      if (!map.has(g.region)) map.set(g.region, []);
      map.get(g.region)!.push(g);
    }
    return map;
  }, [allGroups, agencyQuery, showAll, single]);

  const allSlugs = useMemo(() => agencies.map(a => a.slug), [agencies]);
  // Bulk actions are global. The list is viewport-scoped for readability, but
  // "All" must never turn agencies outside the current map view off.
  const allOn = allSlugs.length > 0 && allSlugs.every(s => selectedAgencies.has(s));
  const allOff = allSlugs.length > 0 && allSlugs.every(s => !selectedAgencies.has(s));

  return (
    <>
      <SearchBox inputRef={agencySearchRef} value={agencyQuery} onChange={setAgencyQuery} placeholder={SEARCH_ANY_PLACEHOLDER} />
      {!single && <div className="flex gap-1 px-1 pt-1">
        <Pill
          tone="outline"
          onClick={() => setSelectedAgencies(applyAgencyBulkSelection(selectedAgencies, allSlugs, true))}
          disabled={allOn}
          className="flex-1"
        >
          {SELECT_ALL_LABEL}
        </Pill>
        <Pill
          tone="outline"
          onClick={() => setSelectedAgencies(applyAgencyBulkSelection(selectedAgencies, allSlugs, false))}
          disabled={allOff}
          className="flex-1"
        >
          {SELECT_NONE_LABEL}
        </Pill>
      </div>}
      <div ref={listRef} className="max-h-64 overflow-y-auto custom-scrollbar flex flex-col gap-0.5">
        {byRegion.size === 0 && (
          <PanelEmpty>{NO_AGENCIES_IN_VIEW}</PanelEmpty>
        )}
        {[...byRegion.entries()].map(([region, groups]) => (
          <AgencyRegionSection key={region} region={region} compact>
            {groups.map(g => {
              const active = g.slugs.every(s => selectedAgencies.has(s));
              const { primary, secondary } = agencyNames({ name: g.name, cities: g.cities, displayArea: g.displayArea, nameQualifier: g.nameQualifier }).list;
              return (
                <button
                  key={g.slugs[0]}
                  onClick={() => {
                    if (single) { setSelectedAgencies(new Set(g.slugs)); return; }
                    const next = new Set(selectedAgencies);
                    if (active) g.slugs.forEach(s => next.delete(s));
                    else g.slugs.forEach(s => next.add(s));
                    setSelectedAgencies(next);
                  }}
                  className={rowBtn(active)}
                  aria-pressed={active}
                  aria-label={g.name}
                >
                  <span className="truncate flex-1 min-w-0">
                    <AgencyName primary={primary} secondary={secondary} tone="inherit" />
                  </span>
                  <span className={`ml-auto w-2 h-2 rounded-full shrink-0 ${active ? 'bg-current' : 'border border-current opacity-30'}`} />
                </button>
              );
            })}
          </AgencyRegionSection>
        ))}
        {!agencyQuery.trim() && !single && (
          <ArrowLink as="button" tone="inline" size="xs" back={showAll} onClick={() => setShowAll(v => !v)} className="mt-1 mb-0.5 mx-2 text-left">
            {showAll ? 'In view only' : `All agencies (${allGroups.length})`}
          </ArrowLink>
        )}
      </div>
    </>
  );
}

/**
 * The main map's Agencies chip and its list (CIV-5718: one piece, so Studio Live's agency filter is the main map's own).
 * `single` picks one agency at a time: the chip always has a value, so it stays filled, and shows no count. Elsewhere the
 * pill shows how many are picked, one included, never an agency's name (CIV-6136; Ryan: "Feel like the Agency pill should
 * not show the name of the agency beside because then it could get big right"). One agency's full name is its hover text.
 */
export function AgenciesChip({ agencies, selectedAgencies, setSelectedAgencies, bounds, open, onToggle, single = false, mapAgencies = agencies }: Omit<AgenciesPanelProps, 'agencyQuery' | 'setAgencyQuery' | 'agencySearchRef'> & {
  /** The agencies the map can draw, all on until someone picks: the list can hold more (an agency whose schedule ended). */
  mapAgencies?: Agency[];
  open: boolean;
  onToggle: () => void;
}) {
  const [agencyQuery, setAgencyQuery] = useState('');
  const agencySearchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) { setAgencyQuery(''); return; }
    setTimeout(() => agencySearchRef.current?.focus(), 50);
  }, [open]);
  const filtered = single || agencies.some(a => !selectedAgencies.has(a.slug));
  const picked = !single && mapAgencies.some(a => !selectedAgencies.has(a.slug));
  const only = selectedAgencies.size === 1 ? agencies.find(a => a.slug === [...selectedAgencies][0]) : undefined;
  // The list picks a parent agency (MTA New York, exo) as one row, so its feeds count as one here too.
  const entries = groupAgencies(mapAgencies.filter(a => selectedAgencies.has(a.slug)));
  const onlyName = !picked ? undefined : only ? agencyNames(only).full : entries.length === 1 ? agencyGroupName(entries[0], a => a.name) : undefined;
  const count = only ? 1 : entries.length;
  const ariaLabel = !picked ? undefined : `${AGENCIES_FILTER_LABEL}: ${onlyName ?? countOf(count, 'agency', 'agencies')}`;
  return (
    <ChipMenu label={AGENCIES_FILTER_LABEL} value={picked ? String(count) : undefined} ariaLabel={ariaLabel} title={onlyName} active={filtered} open={open} onToggle={onToggle} panelClassName="w-56">
      <AgenciesPanel
        agencies={agencies}
        selectedAgencies={selectedAgencies}
        setSelectedAgencies={setSelectedAgencies}
        bounds={bounds}
        agencyQuery={agencyQuery}
        setAgencyQuery={setAgencyQuery}
        agencySearchRef={agencySearchRef}
        single={single}
      />
    </ChipMenu>
  );
}

export const FilterChips: React.FC<FilterChipsProps> = ({
  maxHeadway,
  setMaxHeadway,
  selectedModes,
  setSelectedModes,
  day,
  setDay,
  period,
  setPeriod,
  periodNow,
  agencies,
  mapAgencies,
  selectedAgencies,
  setSelectedAgencies,
  bounds,
  researchMode = false,
  researchDays = ['Weekday'],
  setResearchDays,
  researchFrequency = 15,
  setResearchFrequency,
  researchWindow = 'daytime',
  setResearchWindow,
  nightServiceMode = false,
  nightServiceFrequency = DEFAULT_NIGHT_GRADE,
  setNightServiceFrequency,
  variant = 'full',
  historyDayPicker: historyDayPickerOn = FEATURES.historyDayPicker,
  connectionsBar = null,
}) => {
  // #2144 (CIV-4830): an agency whose schedule is long over leaves the map's lists, this one included. Both lists can still
  // hold it: the first is the whole catalog, and the map's keeps the ones History has.
  const listed = useMemo(() => withoutLongEnded(agencies), [agencies]);
  const listedOnMap = useMemo(() => mapAgencies && withoutLongEnded(mapAgencies), [mapAgencies]);
  const compactTopBar = useMediaQuery(COMPACT_TOP_BAR_QUERY);
  // The phone layout keeps the short pills exactly as they are; wider rows show a picked value while they fit.
  const phoneWidth = useMediaQuery(PHONE_MEDIA_QUERY);
  useColorMode();
  const { openChip, setOpenChip, toggle, rowRef } = useChipRow<ChipId>();
  const chipValues = { fitRef: rowRef, enabled: !phoneWidth, frozen: openChip != null };
  const toggleMode = (id: number) => {
    const next = new Set(selectedModes);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelectedModes(next);
  };

  // An empty set means no mode restriction, so every mode is active by default.
  const modeIsActive = (id: number) => selectedModes.size === 0 || selectedModes.has(id);

  // The top bar's chip, shared with the map apps' menus (topBarChipClass, CIV-1821).
  const chipClass = topBarChipClass;


  const hasActiveCoreFilter = maxHeadway !== Infinity || period !== 'all' || selectedModes.size > 0;

  // #1812: every hook runs before the early returns below.
  const frequencyOptions = useFrequencyOptions();
  if (connectionsBar) {
    const c = connectionsBar;
    const pickedLabel = c.trips.flatMap(([, list]) => list).find(t => t.id === c.tripId)?.label;
    // The research bar's controls (Frequent Service's Day menu, Night's outlined pills), CIV-1353.
    return (
      <div ref={rowRef} className="flex items-center gap-2">
        <div className="relative">
          <button onClick={() => toggle('day')} className={chipClass(true)}>Day<Dot show /></button>
          {openChip === 'day' && <div className={`${PANEL} w-40`}>
            {DAY_TYPES.map(dayType => <button key={dayType} onClick={() => { setDay(dayType); setOpenChip(null); }} className={rowBtn(day === dayType)}>{dayType}</button>)}
          </div>}
        </div>
        <PillGroup outlined label={WAIT_LABEL} value={String(c.wait)} onChange={v => c.setWait(Number(v))}
          options={CONNECTION_WINDOWS.map(value => [String(value), headwayAmount(value)] as const)} />
        <PillGroup outlined label={WALK_LABEL} value={String(c.distance)} onChange={v => c.setDistance(Number(v))}
          options={c.distances.map(m => [String(m), metresText(m)] as const)} />
        <PillGroup outlined label={SIDE_LABEL} value={c.side} onChange={v => c.setSide(v as 'after' | 'before')} options={CONNECTION_SIDE_LABELS} />
        {pickedLabel && (
          <div className="relative">
            <button onClick={() => toggle('trip')} className={chipClass(true)}>{pickedLabel}<Dot show /></button>
            {openChip === 'trip' && <div className={`${PANEL} w-64 max-h-[70vh] overflow-y-auto`}>
              {c.trips.map(([title, list]) => (
                <div key={title}>
                  <p className="px-2 pt-1 pb-0.5 text-xs font-bold text-[var(--text-muted)]">{title}</p>
                  {list.map(t => <button key={t.id} onClick={() => { c.setTripId(t.id); setOpenChip(null); }} className={rowBtn(t.id === c.tripId)}>{t.label}</button>)}
                </div>
              ))}
            </div>}
          </div>
        )}
      </div>
    );
  }

  if (nightServiceMode && setNightServiceFrequency) {
    return (
      <div ref={rowRef} className="flex items-center gap-2">
        <PillGroup outlined label={OVERNIGHT_FREQUENCY_LABEL} value={String(nightServiceFrequency)} onChange={v => setNightServiceFrequency(Number(v) as NightServiceFrequency)}
          options={NIGHT_GRADES.map(value => [String(value), headwayAmount(value)] as const)} />
      </div>
    );
  }

  if (researchMode && setResearchDays && setResearchFrequency && setResearchWindow) {
    const researchButton = (active: boolean) => rowBtn(active);
    const toggleResearchDay = (selected: DayType) => {
      const next = researchDays.includes(selected)
        ? researchDays.filter(dayType => dayType !== selected)
        : [...researchDays, selected];
      if (next.length > 0) setResearchDays(DAY_TYPES.filter(dayType => next.includes(dayType)));
    };
    return (
      <div ref={rowRef} className="flex items-center gap-2">
        <div className="relative">
          <button onClick={() => toggle('day')} className={chipClass(true)}>{DAY_LABEL}<Dot show /></button>
          {openChip === 'day' && <div className={`${PANEL} w-40`}>
            {DAY_TYPES.map(dayType => <button key={dayType} onClick={() => toggleResearchDay(dayType)} className={researchButton(researchDays.includes(dayType))}>{dayType}</button>)}
          </div>}
        </div>
        <PillGroup outlined label={FREQUENCY_LABEL} value={String(researchFrequency)} onChange={v => setResearchFrequency(Number(v) as FrequentServiceFrequency)}
          options={FREQUENT_GRADES.map(value => [String(value), headwayAmount(value)] as const)} />
        <PillGroup outlined label={TIME_WINDOW_LABEL} value={researchWindow} onChange={v => setResearchWindow(v as FrequentServiceWindow)}
          options={(['daytime', 'extended'] as const).map(w => [w, FREQUENT_WINDOW_LABELS[w]] as const)} />
        <div className="relative">
          <button onClick={() => toggle('mode')} className={chipClass(selectedModes.size > 0)}>{MODE_LABEL}<Dot show={selectedModes.size > 0} /></button>
          {openChip === 'mode' && <div className={`${PANEL} w-48`}>
            {modesForView(MODES, 'frequent-service').map(mode => <button key={mode.id} onClick={() => toggleMode(mode.id)} className={researchButton(modeIsActive(mode.id))}>{mode.label}</button>)}
          </div>}
        </div>
      </div>
    );
  }

  // CIV-5046: the "More filters" chip and the "Both maps" label, each shared by the full row and its other layouts.
  const moreFiltersChip = (className: string) => (
    <div className={className}>
      <button onClick={() => toggle('compact')} className={chipClass(hasActiveCoreFilter)}>
        {MORE_FILTERS_LABEL}
        <Dot show={hasActiveCoreFilter} />
      </button>
      {openChip === 'compact' && compactFiltersPanel}
    </div>
  );
  const bothMapsLabel = (padRight: string) => (
    <span title={compactTopBar ? 'Both maps' : undefined} className={`flex items-center gap-1.5 pl-1.5 ${padRight} text-xs font-bold text-[var(--text-primary)] whitespace-nowrap ${CURSOR_ARROW} select-none`}>
      <SideBadge side="A+B" />
      {!compactTopBar && 'Both maps'}
    </span>
  );
  const frequencyChip = (className: string) => (
    <ChipMenu className={className} label={FREQUENCY_LABEL} value={maxHeadway !== Infinity ? headwayAmount(maxHeadway) : undefined} ariaLabel={maxHeadway !== Infinity ? `${FREQUENCY_LABEL}: ${capitalizeFirst(headwayOrBetter(maxHeadway))}` : undefined} active={maxHeadway !== Infinity} open={openChip === 'frequency'} onToggle={() => toggle('frequency')} panelClassName="w-36">
          <ChipOptions value={String(maxHeadway)} onPick={k => { setMaxHeadway(Number(k)); setOpenChip(null); }}
            options={frequencyOptions.map(o => ({ key: String(o.max), label: <LegendItem color={o.color}>{o.label}</LegendItem>, ariaLabel: o.max === Infinity ? SHOW_ALL_ROUTES : capitalizeFirst(headwayOrBetter(o.max)) }))} />
    </ChipMenu>
  );

  const dayChip = (className: string) => (
    <ChipMenu className={className} label={DAY_LABEL} value={day} ariaLabel={`${DAY_LABEL}: ${day}`} active open={openChip === 'day'} onToggle={() => toggle('day')} panelClassName="w-36">
          <ChipOptions value={day} onPick={d => { setDay(d as DayType); setOpenChip(null); }} options={DAY_TYPES.map(d => ({ key: d, label: d }))} />
    </ChipMenu>
  );

  const periodChip = (className: string) => {
    // CIV-4422: with Now picked the chip reads "Now · Midday", and the menu leads with Now. CIV-4570: Now's hint sits directly
    // under it, only while Now is hovered or picked. The period stays in the label (timeChipContent, as on main), not the
    // toggleable value, so a tight row drops the other pills' values but Now always reads its period.
    const nowPeriod = !!periodNow?.active && period !== 'all' ? PERIOD_LABELS[period] : undefined;
    const pickedPeriod = timeChipValue(!!periodNow?.active, period);
    return (
    <ChipMenu className={className} label={timeChipContent(!!periodNow?.active, period)} labelHasValue={!!nowPeriod} value={pickedPeriod} ariaLabel={nowPeriod ? nowPeriodChipLabel(nowPeriod) : pickedPeriod ? `${TIME_LABEL}: ${pickedPeriod}` : undefined} active open={openChip === 'period'} onToggle={() => toggle('period')} panelClassName="w-56">
          <ChipOptions value={periodNow?.active ? NOW_PERIOD : period} onPick={p => { if (p === NOW_PERIOD) periodNow?.pick(); else setPeriod(p as TimePeriod); setOpenChip(null); }}
            options={periodChoices(PERIOD_KEYS, periodNow?.clock).map(([key, label]) => ({ key, label, ...(key === NOW_PERIOD ? { below: <NowPeriodHint className="px-3 pb-1" /> , disabled: periodNow?.disabled } : {}) }))} />
    </ChipMenu>
    );
  };

  const agenciesChip = (
    <AgenciesChip agencies={listed} mapAgencies={listedOnMap} selectedAgencies={selectedAgencies} setSelectedAgencies={setSelectedAgencies} bounds={bounds}
      open={openChip === 'agencies'} onToggle={() => toggle('agencies')} />
  );

  const modeChip = (className: string) => {
    const pickedModeNames = selectedModes.size === 0 ? [] : [
      ...MODES.filter(m => selectedModes.has(m.id)).map(m => m.label),
      ...[...selectedModes].filter(id => !MODES.some(m => m.id === id)).sort((a, b) => a - b).map(id => modeLabel(id)),
    ];
    return (
    <ChipMenu className={className} label={MODE_LABEL} value={selectedModes.size === 0 ? undefined : selectedModes.size === 1 ? pickedModeNames[0] : String(selectedModes.size)} ariaLabel={selectedModes.size === 0 ? undefined : `${MODE_LABEL}: ${pickedModeNames.join(', ')}`} active={selectedModes.size > 0} open={openChip === 'mode'} onToggle={() => toggle('mode')} panelClassName="w-48">
          {MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => toggleMode(m.id)}
              className={rowBtn(modeIsActive(m.id))}
              aria-pressed={modeIsActive(m.id)}
            >
              {m.label}
            </button>
          ))}
          {MODES.some(m => m.id === ON_DEMAND_MODE) && (
            <p className="px-2 pt-1 text-xs leading-snug text-[var(--text-muted)]">{ON_DEMAND_PARTIAL_COVERAGE}</p>
          )}
    </ChipMenu>
    );
  };

  const compactFiltersPanel = (
    <div className={`${MORE_FILTERS_PANEL_SLOT} ${FLOATING_CARD} custom-scrollbar p-3 w-72 ${PANEL_ENTER_TOP} flex flex-col gap-3`}>
      {/* Frequency */}
      <PickerSection title={FREQUENCY_LABEL}><FrequencyPicker value={maxHeadway} onChange={setMaxHeadway} /></PickerSection>
      {/* Day */}
      <PickerSection title={DAY_LABEL}><DayPicker value={day} onChange={setDay} /></PickerSection>
      {/* Time */}
      <PickerSection title={TIME_LABEL}><PeriodPicker value={period} onChange={setPeriod} now={periodNow} /></PickerSection>
      {/* Mode */}
      <div>
        <p className={`${CARD_SECTION} mb-1.5`}>{MODE_LABEL}</p>
        <div className="flex flex-wrap gap-1">
          {MODES.map(m => (
            <Pill size="segment" key={m.id} onClick={() => toggleMode(m.id)} selected={modeIsActive(m.id)}>
              {m.label}
            </Pill>
          ))}
        </div>
        {MODES.some(m => m.id === ON_DEMAND_MODE) && (
          <p className="mt-1.5 text-xs leading-snug text-[var(--text-muted)]">{ON_DEMAND_PARTIAL_COVERAGE}</p>
        )}
      </div>
    </div>
  );

  /** The chip row's own frame, the same for every compact variant. */
  const chipRow = (chips: React.ReactNode) => <div ref={rowRef} className="flex items-center gap-2">{chips}</div>;

  if (variant === 'side') {
    // CIV-6136 (Ryan: every pill shows its pick where the row fits): here too, though the heading beside them names the same picks.
    return <ChipValues {...chipValues}>{chipRow(<>{frequencyChip('')}{dayChip('')}{periodChip('')}</>)}</ChipValues>;
  }

  // CIV-1567 (beta): the full row, Compare's shared group, History's row, Studio's map row and a Studio page's empty row
  // are one row, so switching between them cross-fades: controls a mode doesn't use fade and fold away ("Both maps" and
  // the group outline fade in for Compare), and the ones it keeps stay put (same elements) instead of blinking out and
  // back. CIV-5733: Studio's map and pages joined this row; a separate early-return tree here pops instead of folding.
  if (variant === 'full' || variant === 'shared' || variant === 'history' || variant === 'studio' || variant === 'page') {
    const shared = variant === 'shared';
    const history = variant === 'history';
    const full = variant === 'full';
    const studio = variant === 'studio';
    const page = variant === 'page';
    // The full row tucks Frequency, Day and Time into "More filters" below lg; History and Studio's map always show their own.
    const coreClass = history || studio ? '' : 'hidden min-[64rem]:block';
    return (
      <ChipValues {...chipValues}>
      <div ref={rowRef} className="flex items-center tablet-large-text:flex-wrap tablet-large-text:justify-end tablet-large-text:gap-y-2">
        <ModeCollapse open={full}>
          {/* Compact "More filters" panel — only below lg, in rem so larger text folds the filters sooner (CIV-7578) */}
          {moreFiltersChip('relative min-[64rem]:hidden pr-2')}
        </ModeCollapse>
        <ModeCollapse open={!shared && !page}><div className="pr-2">{frequencyChip(coreClass)}</div></ModeCollapse>
        <ModeCollapse open={full || studio || (history && historyDayPickerOn)}><div className="pr-2">{dayChip(coreClass)}</div></ModeCollapse>
        <ModeCollapse open={!shared && !page}><div className="pr-2">{periodChip(coreClass)}</div></ModeCollapse>
        {/* The shared group's outline and padding are there in both, transparent and pulled back on the full row; the outline fades with "Both maps". */}
        <div
          className={`flex items-center rounded-full border p-0.5 ${shared ? `${TOP_BAR_OUTLINE} ${FOLD_OUTLINE_OPEN}` : `-mx-[3px] border-transparent ${FOLD_OUTLINE_SHUT}`}`}
          role={shared ? 'group' : undefined}
          aria-label={shared ? FILTERS_BOTH_MAPS_LABEL : undefined}
        >
          <ModeCollapse open={shared}>
            {bothMapsLabel('pr-2.5')}
          </ModeCollapse>
          <ModeCollapse open={!history && !page}><div className={studio ? '' : 'pr-2'}>{modeChip(shared || studio ? '' : 'hidden min-[64rem]:block')}</div></ModeCollapse>
          <ModeCollapse open={!history && !studio && !page}>{agenciesChip}</ModeCollapse>
        </div>
      </div>
      </ChipValues>
    );
  }

  if (variant === 'shared') {
    return (
      <ChipValues {...chipValues}>
      <div ref={rowRef} className={COMPARE_GROUP} role="group" aria-label={FILTERS_BOTH_MAPS_LABEL}>
        {bothMapsLabel('pr-0.5')}
        {modeChip('')}
        {agenciesChip}
      </div>
      </ChipValues>
    );
  }

  return (
    <ChipValues {...chipValues}>
    <div ref={rowRef} className="flex items-center gap-2 tablet-large-text:flex-wrap tablet-large-text:justify-end">

      {/* Compact "More filters" panel — only below lg, in rem so larger text folds the filters sooner (CIV-7578) */}
      {moreFiltersChip('relative min-[64rem]:hidden')}

      {/* Frequency, day and time */}
      {frequencyChip('hidden min-[64rem]:block')}
      {dayChip('hidden min-[64rem]:block')}
      {periodChip('hidden min-[64rem]:block')}
      {/* Mode */}
      {modeChip('hidden min-[64rem]:block')}

      {/* Agencies */}
      {agenciesChip}

    </div>
    </ChipValues>
  );
};
