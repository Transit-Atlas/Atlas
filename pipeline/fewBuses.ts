// CIV-7593 (Strategy, 2026-12-26: "the check has to read the bus times first"): the buses of a line at a stop where only 1 or 2 of them
// leave in a part of the day, each with its minute, trip and destination (the field names of CIV-7277's list, which replaces this one).
// Read from each trip itself, so a stop off the row's own path has every bus: NJ Transit 34 to Newark Penn Station at stop 1698, weekday
// midday, has 7, where the row's published counts hold only one lone trip. 3 or more are never written: nothing to take off there.
import { PERIOD_MINUTES, type PeriodKey } from '../shared/config.js';
import { MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { MINUTES_PER_DAY } from '../shared/rules/periods.js';
import type { FewBuses, LeavingBus, UntimedBuses } from '../shared/stopEdges.js';
import type { GeoJsonFeature } from './geojson-types.js';
import { forCrossMidnightWindow } from './headway/windows.js';
import type { StopTripGroup } from './stopDepartureIndex.js';
import { boardsAt } from './stopEligibility.js';
import { t2m } from './transit-utils.js';

type StopTimeRow = { stop_id: string; stop_sequence: string | number; departure_time?: string; arrival_time?: string; pickup_type?: string };
type Slot = { shortName: string; dirId: string; day: string };

/** Night Service has its own rule (CIV-1764), so it is never read here. */
const PERIODS = (Object.keys(PERIOD_MINUTES) as PeriodKey[]).filter(pk => pk !== 'overnight');

/** Where a row holds a stop a card can list it at. A stop left only in stopPeriodCoverageHeadways has no line (Brampton 18 to Bramalea Terminal at 00000230). */
const CARD_STOP_FIELDS = ['stopHeadways', 'stopPeriodHeadways'] as const;
/** Every part of the day a minute falls in: a line with only lone departures at a stop is on its card just where they are. */
const periodsOf = (minute: number): PeriodKey[] => PERIODS.filter(pk => forCrossMidnightWindow([minute], PERIOD_MINUTES[pk].end).some(m => m >= PERIOD_MINUTES[pk].start && m < PERIOD_MINUTES[pk].end));

/**
 * The buses that leave in a period, one per clock minute ("Departures in the same minute count as one", CIV-5146) and each trip once: a loop calls
 * twice, and its second call can be the only one in the period (Broward 15 at 3862 leaves at 5:50 and 6:00 AM, so 3 leave from 6 to 9 AM, not 2).
 */
function leavingIn(buses: readonly LeavingBus[], period: PeriodKey): LeavingBus[] {
  const { start, end } = PERIOD_MINUTES[period], seen = new Set<number>(), trips = new Set<string>();
  return buses
    .flatMap(bus => forCrossMidnightWindow([Math.floor(bus.minute)], end).map(minute => ({ ...bus, minute })))
    .filter(({ minute }) => minute >= start && minute < end)
    .sort((a, b) => a.minute - b.minute)
    .filter(({ minute, trip }) => !trips.has(trip) && !!trips.add(trip) && !seen.has(minute) && !!seen.add(minute));
}

/** Whether a call between two minutes can fall in a period, its minutes written either side of midnight. */
function fallsIn(from: number, to: number, period: PeriodKey): boolean {
  const { start, end } = PERIOD_MINUTES[period];
  return [0, MINUTES_PER_DAY, -MINUTES_PER_DAY].some(day => from + day < end && to + day >= start);
}

/**
 * Writes `stopFewBuses` on each row, by its own destination (as stopDepsByHeadsignGroup keys it). A station's platforms are read together, a
 * trip once. Nothing is written for a line's stop where a trip has no time, or where its times are only a frequencies.txt template's, nor where
 * the direction's buses to places with no line there bring it to 3: Brampton 18 at 00000230, Sunday late, has 1 bus under "DIXIE SOUTH" and 2
 * that end at Bramalea Terminal, whose own line leaves this stop off, so "1 trip" would hide two buses. CTtransit 83
 * at 8315, weekday AM peak: 1 bus via CT State and 3 via McKee St, whose line there is only an evening bus.
 * `stopUntimedBuses` names the line's trips at stops where nothing was saved for want of a time, so a card that also stands for one of them can
 * tell that more buses may leave: Glendale Beeline 3 at Harvard & Louise, weekday evening, has 1 bus at stop 269 and 3 others at 170 to 173, untimed.
 */
export function applyFewBuses(ctx: {
  slots: Iterable<[GeoJsonFeature, Slot]>;
  destinationOf: (feature: GeoJsonFeature) => string | null;
  tripGroupByTripId: ReadonlyMap<string, readonly StopTripGroup[]>;
  stopTimesByTripId: ReadonlyMap<string, readonly StopTimeRow[] | undefined>;
  templateTripIds: ReadonlySet<string>;
  childToParent: ReadonlyMap<string, string>;
}): void {
  const rows = new Map<string, { way: string; destination: string; features: GeoJsonFeature[]; stations: Set<string>; lone: Set<string> }>();
  for (const [feature, slot] of ctx.slots) {
    const destination = ctx.destinationOf(feature);
    if (!destination) continue;
    const way = `${slot.shortName}::${slot.dirId}::${slot.day}`, key = `${way}::${destination}`;
    const row = rows.get(key) ?? rows.set(key, { way, destination, features: [], stations: new Set(), lone: new Set() }).get(key)!;
    row.features.push(feature);
    for (const field of CARD_STOP_FIELDS) for (const id of Object.keys((feature.properties as Record<string, object | undefined>)[field] ?? {})) row.stations.add(ctx.childToParent.get(id) ?? id);
    for (const [id, minutes] of Object.entries((feature.properties.stopLoneDepartures as Record<string, number[]> | undefined) ?? {})) for (const period of minutes.flatMap(periodsOf)) row.lone.add(`${ctx.childToParent.get(id) ?? id}|${period}`);
  }
  // line -> station (or stop) -> its buses, each at its own platform; null where one of them has no time of its own.
  const buses = new Map<string, Map<string, (LeavingBus & { stop: string })[] | null>>();
  // line -> its calls at stops where one of its buses has no time: the stop, the trip, and the minutes it falls between (its own, where it has one).
  const calls = new Map<string, { station: string; stop: string; trip: string; from: number; to: number }[]>();
  // direction and day -> station -> its buses going to a place with no line on that stop's card.
  const unlisted = new Map<string, Map<string, LeavingBus[]>>();
  for (const [trip, groups] of ctx.tripGroupByTripId) {
    const lines = groups.filter(g => g.inHeadsign).map(g => ({ way: `${g.shortName}::${g.dirId}::${g.dayType}`, key: `${g.shortName}::${g.dirId}::${g.dayType}::${g.headsign ?? ''}`, sign: g.headsign ?? '' }));
    if (!lines.length) continue;
    const path = [...(ctx.stopTimesByTripId.get(trip) ?? [])].sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const visits = path.slice(0, -1).filter(boardsAt), times = path.map(v => t2m(v.departure_time || v.arrival_time || ''));
    for (const { way, key, sign } of lines) {
      const row = rows.get(key);
      for (const visit of visits) {
        const station = ctx.childToParent.get(visit.stop_id) ?? visit.stop_id;
        const minute = ctx.templateTripIds.has(trip) ? null : t2m(visit.departure_time || visit.arrival_time || '');
        if (minute !== null && !row?.stations.has(station) && !periodsOf(minute).some(pk => row?.lone.has(`${station}|${pk}`))) {
          const there = unlisted.get(way) ?? unlisted.set(way, new Map()).get(way)!;
          (there.get(station) ?? there.set(station, []).get(station)!).push({ minute, trip, destination: sign });
        }
        if (!row) continue;
        if (!ctx.templateTripIds.has(trip)) {
          const i = path.indexOf(visit), before = times.slice(0, i + 1).findLast(m => m !== null), after = times.slice(i).find(m => m !== null);
          const from = before ?? after, to = after ?? before;
          if (from != null && to != null) (calls.get(key) ?? calls.set(key, []).get(key)!).push({ station, stop: visit.stop_id, trip, from, to });
        }
        const byStation = buses.get(key) ?? buses.set(key, new Map()).get(key)!, here = byStation.get(station);
        if (minute === null || here === null) byStation.set(station, null);
        else byStation.set(station, [...(here ?? []), { minute, trip, destination: row.destination, stop: visit.stop_id }]);
      }
    }
  }
  for (const [key, byStation] of buses) {
    const few: FewBuses = {}, { way, features, stations, lone } = rows.get(key)!, noLine = unlisted.get(way);
    for (const [station, here] of byStation) {
      for (const period of here ? PERIODS : []) {
        if (!stations.has(station) && !lone.has(`${station}|${period}`)) continue; // no line on this stop's card
        const leaving = leavingIn(here!, period) as (LeavingBus & { stop: string })[];
        if (leaving.length === 0 || leaving.length >= MIN_SCHEDULE_DEPARTURES) continue;
        if (leavingIn([...leaving, ...(noLine?.get(station) ?? []).filter(b => !leaving.some(l => l.trip === b.trip))], period).length >= MIN_SCHEDULE_DEPARTURES) continue;
        for (const { stop, ...bus } of leaving) ((few[stop] ??= {})[period] ??= []).push(bus);
      }
    }
    if (!Object.keys(few).length) continue;
    const saved = new Set(Object.values(few).flatMap(byPeriod => Object.keys(byPeriod) as PeriodKey[])), untimed: UntimedBuses = {};
    for (const { station, stop, trip, from, to } of calls.get(key) ?? []) {
      if (byStation.get(station) !== null) continue;
      for (const period of saved) if (fallsIn(from, to, period)) ((untimed[stop] ??= {})[period] ??= []).push(trip);
    }
    for (const feature of features) Object.assign(feature.properties as Record<string, unknown>, { stopFewBuses: few }, Object.keys(untimed).length ? { stopUntimedBuses: untimed } : {});
  }
}
