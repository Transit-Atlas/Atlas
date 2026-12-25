/**
 * CIV-6940 (#2154; Strategy 2026-12-23, from Ryan's CIV-4425 "destination rows show only their own buses, never the shared
 * stretch's figure" and CIV-5144 "Hide the row when it has no trips"): what a route card row does when none of its own buses
 * count at the stop its number is read at, so the number is its stretch's other buses' (LA Metro 720 Saturday evening:
 * "to Sepulveda, every 16", though the last bus there leaves at 3:44 PM). Pure functions; buildRouteCardModel applies them.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { departuresInPeriodClockHours } from './routeRuns';
import { directionStretch, rowStretch } from './measuringStop';
import { agencyNamedRow } from './stretchCard';
import { isStartingLegRow } from './routeCardRowValue';

/** `leave`: the row comes off. `names`: it goes to these signs instead, most buses first. `trips`: its own few buses at `stop`. `own`: its own buses' wait at `stop`. */
export type BorrowedRowFix =
  | { fix: 'leave' }
  | { fix: 'names'; to: ShapeProperties[] }
  | { fix: 'trips'; trips: number; stop: string }
  | { fix: 'own'; every: number };

/** A row that shows a number: the number, whether it names a time or a gap beside it ("until 9:47 PM", "with one 40 min gap"), and whether that is a time. */
export interface BorrowedRowInput { feature: ShapeProperties; shown: number | undefined; worded: boolean; timed: boolean }

const signOf = (d: ShapeProperties) => (d.headsign ?? '').trim().toLowerCase();
// A row read at the map's stop carries its stretch's hours; its own are kept beside them (readCardAtMapStop).
const startsIn = (d: ShapeProperties, period: PeriodKey) => departuresInPeriodClockHours([{ departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour }], period);

/** The buses under one sign in the period: how many leave its first stop, and the most that leave any one stop. */
interface SignBuses { feature: ShapeProperties; starts: number; most: number; stop: string | null; at: Map<string, number> }

function busesBySign(direction: readonly ShapeProperties[], period: PeriodKey): Map<string, SignBuses> {
  const out = new Map<string, SignBuses>();
  for (const d of direction) {
    const sign = signOf(d);
    if (!sign) continue;
    const starts = startsIn(d, period);
    const seen = out.get(sign);
    const buses: SignBuses = seen ?? { feature: d, starts: 0, most: 0, stop: null, at: new Map() };
    if (seen && starts > startsIn(seen.feature, period)) buses.feature = d;
    buses.starts += starts;
    for (const stop of d.stopOrder ?? []) {
      // A stop the data counts has no entry for a part of the day none of these buses leave it in: that is 0, not unknown.
      const counts = d.stopOwnDepartures?.[stop];
      if (!counts) continue;
      const n = counts[period] ?? 0;
      buses.at.set(stop, Math.max(n, buses.at.get(stop) ?? 0));
      if (n > buses.most) { buses.most = n; buses.stop = stop; }
    }
    out.set(sign, buses);
  }
  return out;
}

/** The places 3 or more buses go to, most first; where none has 3, all of them (Strategy, 2026-12-23). */
function placesServed(buses: ReadonlyArray<{ feature: ShapeProperties; n: number }>): ShapeProperties[] {
  const running = buses.filter(b => b.n > 0).sort((a, b) => b.n - a.n);
  const regular = running.filter(b => b.n >= MIN_SCHEDULE_DEPARTURES);
  const places = (regular.length > 0 ? regular : running).map(b => b.feature);
  // Two signs for one last stop are one place, named without the way there when only some of the buses go that way (PVTA R14: "Pheasant
  // Hill via Maple" and "Pheasant Hill").
  return places.filter(d => !places.some(o => o !== d && o.stopOrder?.length && o.stopOrder.at(-1) === d.stopOrder?.at(-1) && signOf(o) !== signOf(d) && signOf(d).startsWith(signOf(o))));
}

/**
 * What each borrowed row becomes. `rows` are the direction's rows that show a number, `direction` every feature of that direction.
 * A row whose own buses are counted, one an agency setting names, and one the data has no count for are left out: they stay.
 */
export function borrowedRowFixes(rows: readonly BorrowedRowInput[], others: readonly ShapeProperties[], direction: readonly ShapeProperties[], period: TimePeriod): Map<ShapeProperties, BorrowedRowFix> {
  const fixes = new Map<ShapeProperties, BorrowedRowFix>();
  // 2 to 6 AM is the direction's night verdict, not a row's number (CIV-1764).
  if (period === 'all' || period === 'overnight') return fixes;
  if (rows.every(row => direction.some(d => signOf(d) === signOf(row.feature) && startsIn(d, period) > 0))) return fixes;
  const signs = busesBySign(direction, period);
  const named = new Set<string>();
  for (const { feature, shown, worded, timed } of rows) {
    const own = signs.get(signOf(feature));
    if (!own || own.starts > 0 || own.at.size === 0 || agencyNamedRow(feature)) continue;
    // A row for buses that start partway (CIV-4956, "from A to B") reads every bus on its leg, counted at the leg's own stop.
    const legs = isStartingLegRow(feature) ? (direction.find(d => d.pieceReadings)?.pieceReadings?.pieces ?? []).filter(p => p.from != null && p.periods[period]) : [];
    const leg = legs.find(p => p.index === feature.stretchIndex)?.refStop;
    if (isStartingLegRow(feature) && leg == null) continue;
    const countedAt = (stop: string) => [...signs.values()].some(b => b.at.has(stop));
    if (leg != null && !countedAt(leg)) {
      // The leg starts at a stop no destination's counts hold (Muni 1 at Sacramento + Presidio): its buses are those that join after
      // their line's first stop. With two such legs they can't be told apart, so the row stays as it is.
      if (own.most > 0 || legs.filter(p => !countedAt(p.refStop)).length !== 1) continue;
      const to = placesServed([...signs.values()].map(b => ({ feature: b.feature, n: b.most - (b.at.get(b.feature.stopOrder?.[0] ?? '') ?? b.most) })).filter(b => b.n >= MIN_SCHEDULE_DEPARTURES));
      if (to.length > 0) fixes.set(feature, { fix: 'names', to });
      continue;
    }
    const ownBuses = leg != null ? own.at.get(leg) ?? 0 : own.most;
    const stop = leg ?? own.stop;
    if (ownBuses >= MIN_CARD_ROW_DEPARTURES) {
      const every = stop != null ? direction.find(d => signOf(d) === signOf(feature) && d.stopOwnPeriodHeadways?.[stop]?.[period] != null)?.stopOwnPeriodHeadways?.[stop]?.[period] : undefined;
      // Only a longer wait: a stop where its buses bunch closer never makes the row read more often than it did. A row that names a time
      // stays as it is: the wait at its own stop comes with no time of its own here (TTC 301, SEPTA B1 OWL).
      if (every != null && shown != null && every > shown && !timed) fixes.set(feature, { fix: 'own', every });
      continue;
    }
    const coveredByOthers = others.some(o => o !== feature && (signs.get(signOf(o))?.starts ?? 0) > 0);
    const othersRun = [...signs.values()].some(b => b !== own && b.starts > 0);
    // The only row while other buses run is named for those below, never "1 trip" over 5 buses (NORTA 103 weekday morning).
    if (ownBuses > 0 && stop != null && (coveredByOthers || !othersRun)) {
      // Where no other sign runs, the words beside the number are these buses' own (Camtran 12 "until 9:47 PM"), as on any row of 3 trips.
      if (!worded || othersRun) fixes.set(feature, { fix: 'trips', trips: ownBuses, stop });
      continue;
    }
    if (leg != null) {
      const to = placesServed([...signs.values()].map(b => ({ feature: b.feature, n: b.at.get(leg) ?? 0 })));
      // It tells a planner nothing the other rows don't where nearly all the buses to those places come along this leg (TTC 501 "to
      // Humber"); where 3 or more of them join later, the leg's buses are their own (Muni 1 to Drumm + Clay).
      const saysMore = to.some(place => {
        const all = signs.get(signOf(place))!;
        return !others.some(o => o !== feature && !isStartingLegRow(o) && signOf(o) === signOf(place)) || all.most - (all.at.get(leg) ?? 0) >= MIN_SCHEDULE_DEPARTURES;
      });
      if (to.length > 0 && saysMore) { fixes.set(feature, { fix: 'names', to }); continue; }
    } else if (!coveredByOthers) {
      // Where no sign has a start counted in the period, the buses at the stops say who runs (LA Metro 217 Late, to Vermont / Santa Monica).
      const running = [...signs.values()].filter(b => b !== own && b.starts > 0);
      const buses = running.length > 0 ? running : [...signs.values()].filter(b => b !== own && b.most > 0);
      // The number is a wait at one stop, so the row names only the places its buses go on to from there (CTA 82 Late at Homan / Le Moyne:
      // Devon & Kedzie, not Homan & Jackson, where the other buses end before it).
      const readAt = (rowStretch(feature) ?? directionStretch(feature))?.refStop;
      const there = (b: SignBuses) => (readAt != null ? b.at.get(readAt) ?? 0 : 0);
      // Its own buses there count too (TTC 306 Saturday Late at Gerrard & Woodbine: 2 to High Park, 2 to Coxwell and Queen).
      const passing = [...buses, own].filter(b => there(b) > 0);
      // Counted there, a place's buses are those that pass that stop (CTA 80 weekday Late: 4 to Irving Park & Harlem, 2 to Forest Preserve,
      // not the 4 that leave earlier). With none counted there, a sign counted at other stops doesn't come by; one the data counts at no
      // stop may (DART Orange, Saturday Late at Victory: Fair Park, not Bachman).
      const uncounted = readAt != null ? buses.filter(b => b.at.size === 0) : [];
      const to = passing.length > 0
        ? placesServed(passing.map(b => ({ feature: b.feature, n: there(b) })))
        : placesServed((uncounted.length > 0 ? uncounted : buses).map(b => ({ feature: b.feature, n: Math.max(b.starts, b.most) })));
      const names = to.map(signOf).join('|');
      if (to.length === 0 || (to.length === 1 && to[0] === own.feature)) continue;
      // Two rows whose buses go to the same places are one row (LA Metro 4, Sunday late: both rows' buses end at 5th / Colorado).
      fixes.set(feature, named.has(names) ? { fix: 'leave' } : { fix: 'names', to });
      named.add(names);
      continue;
    }
    // A direction with buses never loses its last row.
    if (coveredByOthers) fixes.set(feature, { fix: 'leave' });
  }
  // A "from A to B" row with no number names the row's end too, so it follows that row's new name (NFTA 14 Sunday evening).
  for (const o of others) {
    const renamed = isStartingLegRow(o) && !fixes.has(o) ? [...fixes].find(([d, f]) => f.fix === 'names' && !isStartingLegRow(d) && signOf(d) === signOf(o)) : undefined;
    if (renamed) fixes.set(o, renamed[1]);
  }
  return fixes;
}
