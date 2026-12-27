/**
 * CIV-7471: route_standards' reading of a clock span's first and last waits, each direction alone (directionWaits), in words: what makes
 * the route miss, and what makes it pass on its main part only. Names are read only for a route that has something to say.
 */
import type { McpAgency, RouteSummary } from '../shared/mcpStore';
import type { DayType } from '../shared/rules/days';
import { vehicleWordForLabel } from '../shared/modeVehicles';
import * as data from './atlasData';
import * as trips from './tripData';
import { withPlaces } from '../shared/timetable';
import { directionNames } from './atlasData/cardLines';
import { directionWaits } from './atlasData/standardEdges';
import { MCP_ANSWER_NOTES as N } from './answerNotes';

export async function standardDirections(a: McpAgency, day: DayType, r: RouteSummary, span: { start: number; end: number }, every: number, together: readonly ('open' | 'close')[] = []): Promise<{ misses: string[]; mainPart: string[] } | null> {
  const read = await trips.routeTripsByEnds(a.slug, r.routeIds, day);
  if (!read?.trips.length) return null;
  const out = { misses: [] as string[], mainPart: [] as string[] };
  const saysSomething = (ways: ReturnType<typeof directionWaits>) => ways.some(w => w.noWhole || w.misses.length || w.mainPart.length || w.noLonger != null);
  // CIV-7698: read again with an end as a place, not one stop. That only ever counts more trips, so a route with nothing to say needs no stops read,
  // unless a trip outside the hours could count: the first or last one inside them is then no longer the day's own first or last.
  const couldEndLater = read.trips.some(x => x.short && (x.start < span.start || x.start >= span.end));
  if (!couldEndLater && !saysSomething(directionWaits(read.trips, span, every, together))) return out;
  const stops = await data.stopsOf(a).catch(() => []), stopById = new Map(stops.map(s => [s.id, s] as const));
  for (const s of stops) if (s.parent && !stopById.has(s.parent)) stopById.set(s.parent, s);
  const placed = withPlaces(read.trips, read.ends, id => stopById.get(id)), startsAt = new Map(placed.map(x => [x.ends, x.between!.split('|')[0]] as const));
  const ways = directionWaits(placed, span, every, together);
  if (!saysSomething(ways)) return out;
  const rows = await data.routeWithRows(a, day, r), names = directionNames(rows, await data.cardDirectionContext(a, rows));
  const nameOf = new Map(stops.flatMap(s => (s.parent ? [[s.parent, s.name] as const] : [])).reverse());
  for (const s of stops) nameOf.set(s.id, s.name);
  const place = (id: string) => nameOf.get(id) ?? id, vehicle = vehicleWordForLabel(r.mode);
  for (const w of ways) {
    const way = names.get(w.dir) ?? null, ends = (k: number) => read.ends[k].map(place) as [string, string];
    if (w.noWhole) out.misses.push(N.standardNoWholeTrip(way, span));
    for (const m of w.misses) out.misses.push(N.standardDirectionMiss(way, m.side, m.wait, vehicle, ends(m.trip.ends)[0], m.trip.start, span, m.others.length ? (m.side === 'open' ? m.others[0] : m.others[m.others.length - 1]).start : null, m.beyond != null, m.branch));
    if (w.noLonger != null) out.mainPart.push(N.standardNoLongerTrip(way, ends(w.noLonger), span));
    for (const m of w.mainPart) {
      const from = startsAt.get(m.trip.ends), rest = m.restOfDay, alike = rest.filter(x => startsAt.get(x.ends) === from).length;
      out.mainPart.push(m.beyond != null ? N.standardMainPartInHours(way, m.side, ends(m.trip.ends), m.trip.start, m.beyond, span)
        : N.standardMainPart(way, m.side, ends(m.trip.ends), m.trip.start, !rest.length ? null : alike === 0 ? 'start' : alike === rest.length ? 'end' : 'both'));
    }
  }
  return out;
}
