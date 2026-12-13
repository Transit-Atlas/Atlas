/**
 * CIV-5419: a route's departures for route_standards' partly covered periods, one list per direction. Each direction is read
 * at the stop the map grades it at (shared/measuringStop.ts: the direction's main stretch's stop), from the published
 * timetable as stop_frequency reads a stop, never both directions pooled. Where that can't be read (no timetable, a
 * direction with no measuring stop, or two directions sharing one stop id, which a stop reading can't tell apart), the
 * route's own trip starts per headsign stand in, and each reading says which it is.
 */
import type { McpAgency, RouteSummary } from '../shared/mcpStore';
import type { DayType } from '../shared/rules/days';
import { rowReadStop } from '../shared/measuringStop';
import { cardRows } from './atlasData/cardLines';
import { dirIdNum } from '../shared/routeCardTrunk';
import * as data from './atlasData';
import * as trips from './tripData';
import type { DirectionTimes } from './atlasData/partialPeriods';

export async function partialPeriodReadings(agency: McpAgency, day: DayType, r: RouteSummary): Promise<DirectionTimes[] | null> {
  const rows = cardRows((await data.routeWithRows(agency, day, r)).rows);
  const stopOf = new Map<string, string>();
  for (const row of rows) {
    const dir = String(dirIdNum(row.directionId as string | number | null | undefined));
    const stop = rowReadStop(row as never);
    if (stop && !stopOf.has(dir)) stopOf.set(dir, stop);
  }
  const dirs = new Set(rows.map(row => String(dirIdNum(row.directionId as string | number | null | undefined))));
  const stops = [...stopOf.values()];
  if (dirs.size && stopOf.size === dirs.size && new Set(stops).size === stops.length) {
    const read: DirectionTimes[] = [];
    for (const stop of stops) {
      const deps = (await trips.rawDeparturesAtStop(agency.slug, '', day, stop, r.routeIds).catch(() => null))?.flat() ?? [];
      if (!deps.length) { read.length = 0; break; }
      const label = trips.mostCommon(deps.map(d => trips.towardsOfDeparture(d.headsign, d.route)), 1)[0] ?? '';
      read.push({ label: label ? `towards ${label}` : 'one direction', times: deps.map(d => d.start).sort((a, b) => a - b), source: 'measuring stop' });
    }
    if (read.length === stops.length) return read;
  }
  // Fallback: the route's own trip starts per headsign (the first stop of each trip), when no measuring stop can be read.
  const byHeadsign = await trips.routeStartsByHeadsign(agency.slug, r.routeIds, day);
  if (!byHeadsign?.size) return null;
  return [...byHeadsign].map(([headsign, times]) => ({ label: `towards ${headsign}`, times: [...times].sort((a, b) => a - b), source: 'trip starts' as const }));
}
