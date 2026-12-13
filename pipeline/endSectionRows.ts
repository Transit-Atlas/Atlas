import { PERIOD_KEYS } from '../shared/config.js';
import { type DayType } from '../shared/rules/days.js';
import type { DirectionStretches, Stretch } from './tripSets.js';

/**
 * CIV-3802 (agency-only: the shared version, naming the main row after the pattern that ends where the main stretch ends,
 * got 4 of 16 sampled renames wrong): a named route-direction-day whose rows each stand for the section their pattern ends
 * on. GO Lakeshore West westbound: every train runs to Aldershot GO, the hourly ones go on to West Harbour GO (their last
 * stop) and a few to Confederation GO. Rows stood for the longest tail their stops cover, so the one row read "to
 * Confederation GO: every 30" and West Harbour GO had none, because the trips that end there only arrive (#1425).
 * The setting names only where; the sections, their figures and the row each feature stands for are computed from the
 * direction's own trips and patterns (stampStretchShadow). In a named direction-day:
 * - each pattern that runs on past the main stretch gets a section: the stops it adds beyond the shorter patterns;
 * - a section is read at its last stop over every trip that reaches it, arrivals included;
 * - a row stands for the section its pattern ends on (the main stretch when it ends where the main stretch ends), and reads
 *   that section's figure wherever the section publishes one.
 */
export interface EndSectionRow {
  /** The route's group key as the stretches name it (routeShortName, or `id:<route_id>` for a route with none). */
  routeShortName: string;
  directionId: number;
  day: DayType;
  /**
   * CIV-4198, opt-in (absent: the rule above, unchanged). Which trips a section's row reads, and what becomes of the tails the
   * direction already had where a section lies:
   * - 'ending': only the trips that end on the section (a bus that goes on through it is not the row's own), and a whole tail on the
   *   same run as a section gets no card line of its own (it still counts toward the direction's figures), and a by-trips one is dropped;
   * - 'reaching': every trip that reaches the section, through buses included. A section that a whole tail of the direction already
   *   holds is not added: the row stands for that tail and reads its figure; a by-trips tail a section repeats is dropped.
   * RIPTA 20 southbound: 7 buses end at TF Green Airport, 17 more pass it on their way to Job Lot.
   */
  trips?: EndSectionTrips;
  /** Where the issue is tracked. */
  issue?: string;
  /** When it was added (YYYY-MM-DD), for the exceptions list. */
  date?: string;
  /** Why, with what the card showed (shown in review, not on the map). */
  reason: string;
}

export type EndSectionTrips = 'ending' | 'reaching';

/** The direction keys (`route::dir::day`) the stretches use, for stampStretchShadow. */
export function endSectionKeys(rows: readonly EndSectionRow[] | undefined): Set<string> {
  return new Set((rows ?? []).map(r => `${r.routeShortName}::${r.directionId}::${r.day}`));
}

/** The direction keys of the rows that choose which trips a section reads (CIV-4198), with their choice. */
export function endSectionTrips(rows: readonly EndSectionRow[] | undefined): Map<string, EndSectionTrips> {
  return new Map((rows ?? []).flatMap(r => (r.trips ? [[`${r.routeShortName}::${r.directionId}::${r.day}`, r.trips] as const] : [])));
}

/** True when every stop of `inner` is one of `outer`'s. */
const holds = (outer: readonly string[], inner: readonly string[]) => inner.length > 0 && inner.every(stop => outer.includes(stop));
/** The same run off the main stretch: one's stops all lie in the other's (a tail that runs on past where a pattern ends, or the same stops twice). */
const sameRun = (a: readonly string[], b: readonly string[]) => holds(a, b) || holds(b, a);

/**
 * The direction's stretches with an end section added for each pattern that runs on past the main stretch. `ownStops` are the
 * drawn patterns' stops in travel order. The sections are by-trips tails (listed after the others, left out of every
 * direction value), speak in every period, and are never hidden for not running through one (#1115): the row is named in the
 * setting, so a period it runs little in reads as limited, not as no row.
 */
export function withEndSections(d: DirectionStretches, ownStops: readonly (readonly string[])[], trips?: EndSectionTrips): DirectionStretches {
  const { main, timesAtStop } = d;
  if (!main || !timesAtStop) return d;
  const onMain = new Set(main.stops);
  const lastMain = (stops: readonly string[]) => stops.reduce((at, stop, i) => (onMain.has(stop) ? i : at), -1);
  // What each pattern adds past the main stretch, one per end stop (the longest when several end at the same one).
  const byEnd = new Map<string, readonly string[]>();
  for (const stops of ownStops) {
    if (!main.stops.every(stop => stops.includes(stop))) continue;
    const beyond = stops.slice(lastMain(stops) + 1);
    if (beyond.length === 0) continue;
    const end = beyond[beyond.length - 1];
    if ((byEnd.get(end)?.length ?? 0) < beyond.length) byEnd.set(end, beyond);
  }
  const sections: Stretch[] = [];
  const taken = new Set<string>();
  for (const beyond of [...byEnd.values()].sort((a, b) => a.length - b.length)) {
    const stops = beyond.filter(stop => !taken.has(stop));
    if (stops.length === 0) continue;
    stops.forEach(stop => taken.add(stop));
    // 'reaching': a section the direction already has a whole tail for (the tail runs the same stops, or on past where the pattern ends)
    // is that tail, read as it already is.
    if (trips === 'reaching' && d.tails.some(t => !t.byTrips && holds(t.stops, stops))) continue;
    const refStop = stops[stops.length - 1];
    // 'ending': only the trips that end here, read at the same stop, their own times (their arrivals are the section's departures).
    const read = (trips === 'ending' ? timesAtStop(refStop, true) : timesAtStop(refStop)) as ReturnType<typeof timesAtStop> & { countedTrips?: ReadonlySet<string> };
    // Arrivals count: the trips that end at the section's last stop are the section's own, so they stand for it (departingTrips
    // is every counted trip, where a stretch's leaves them out, #1425).
    sections.push({
      kind: 'tail', stops, refStop, lengthKm: 0, ...read, position: 'after', byTrips: true, endSection: true,
      activeIn: PERIOD_KEYS, departingTrips: read.countedTrips,
    });
  }
  if (sections.length === 0 && !trips) return d;
  // The tails a section repeats. A by-trips one is dropped in both modes (it votes in no direction value). A whole tail on the same run as a
  // section ('ending') stays, since it votes in the direction's values and tiers, but no card line is made for it (coveredByEndSection).
  const repeated = (t: Stretch) => sections.some(s => sameRun(s.stops, t.stops));
  const tails = trips === undefined
    ? d.tails
    : d.tails.flatMap(t => (!repeated(t) ? [t] : t.byTrips ? [] : trips === 'ending' ? [{ ...t, coveredByEndSection: true as const }] : [t]));
  return sections.length === 0 && tails.length === d.tails.length && tails.every((t, i) => t === d.tails[i]) ? d : { ...d, tails: [...tails, ...sections] };
}

/**
 * Where a feature of a named direction-day stands: the end section its pattern ends on, or the main stretch when it ends where
 * the main stretch ends. Null when its end is neither (the usual rule then applies). With `trips` 'reaching', a whole tail of
 * the direction that ends there stands in for a section that was not added.
 */
export function endSectionSlot(d: DirectionStretches, ownStops: readonly string[], trips?: EndSectionTrips): { role: 'main' | 'tail'; index: number } | null {
  const main = d.main;
  const end = ownStops[ownStops.length - 1];
  if (!main || end == null || !main.stops.every(stop => ownStops.includes(stop))) return null;
  if (end === main.stops[main.stops.length - 1]) return { role: 'main', index: 0 };
  const index = d.tails.findIndex(t => t.endSection === true && t.stops[t.stops.length - 1] === end);
  if (index >= 0 || trips !== 'reaching') return index >= 0 ? { role: 'tail', index } : null;
  const whole = d.tails.findIndex(t => !t.byTrips && t.stops.includes(end));
  return whole >= 0 ? { role: 'tail', index: whole } : null;
}
