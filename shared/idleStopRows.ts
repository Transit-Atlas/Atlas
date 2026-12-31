import type { PeriodKey } from './config';
import type { ShapeProperties } from './cardTypes';
import { totalDepartures } from './combinedService';
import type { DayType } from './dayTypes';
import { countLeavesOneOut, routeLeavesIn, type LeavingByAgency } from './leavingHours';
import { buildRouteFacts } from './routeFacts';
import { rowLeavingFrom } from './stopLeavingValues';

/** The card's stops and data, as routesAtStop has them. */
interface CardData {
  siblingIdsByAgency: Record<string, Set<string>>;
  routesByAgency: Record<string, Set<string>>;
  leavingByAgency?: LeavingByAgency;
  layers: Record<string, GeoJSON.FeatureCollection>;
  day: DayType;
  period: PeriodKey;
}

/**
 * One pattern's own buses leaving the stops; a station's count is never passed by the sum of its bays'. Its lone trips aren't counted: some go
 * elsewhere (Metro-North 2 at Melrose, weekday evening: the 7:05 PM to Mt Vernon West is saved with North White Plains' trains).
 */
function patternBuses(published: ShapeProperties, stopIds: ReadonlySet<string>, stationOf: (id: string) => string | null | undefined, period: PeriodKey): number {
  const p = rowLeavingFrom(published, stopIds, period);
  const at = (id: string): number => (p.stopOwnDepartures?.[id] ?? p.stopBranchDepartures?.[id])?.[period] ?? 0;
  const byPlace = new Map<string, string[]>();
  for (const id of stopIds) { const place = stationOf(id) || id; byPlace.set(place, [...(byPlace.get(place) ?? []), id]); }
  return totalDepartures([...byPlace].map(([place, ids]) => {
    if (ids.includes(place)) return at(place);
    const bays = totalDepartures(ids.map(at));
    return ids.length > 1 && p.stopOwnDepartures?.[place] ? Math.min(bays, at(place)) : bays;
  }));
}

/**
 * CIV-7567 (Strategy, 2026-12-30): whether the lines left on a stop card count every bus of the route that leaves the card's stops in the part of the
 * day, so a line none of whose own buses come can go. Not known: false, and the line stays. TriMet 100 at 9833, weekday late evening: "Cleveland
 * Ave MAX Station: Irregular" was all that showed the 11:20 and 11:51 PM trains to Ruby Junction, which no line names.
 * Two patterns to one destination can count the same buses, so only the larger count is taken: too few keeps a line, never drops one.
 */
export function linesCountEveryBus(name: string, slug: string, left: ReadonlyArray<{ directionId: number; headsign: string | null }>, c: CardData): boolean {
  const saved = c.leavingByAgency?.[slug], stopIds = c.siblingIdsByAgency[slug] ?? new Set<string>();
  if (!saved?.hours) return false;
  const rows = (c.layers[slug]?.features ?? []).map(f => f.properties as unknown as ShapeProperties)
    .filter(p => (p as { stopId?: unknown }).stopId == null && p.day === c.day && p.routeId != null && c.routesByAgency[slug]?.has(p.routeId) && buildRouteFacts(p, slug).shortName === name);
  const routeIds = [...new Set(rows.map(p => p.routeId!))];
  const leaving = routeIds.length > 0 ? routeLeavesIn(saved.hours, routeIds, stopIds, saved.stationOf, c.day, c.period) : null;
  if (!leaving || countLeavesOneOut(saved.hours, routeIds, stopIds, c.day, c.period)) return false;
  const most = new Map<string, number>();
  for (const p of rows) {
    const line = left.find(b => b.directionId === (p.directionId ?? 0) && (b.headsign ?? '') === (p.headsign ?? ''));
    if (!line) continue;
    const key = `${p.routeId}::${line.directionId}::${line.headsign ?? ''}`;
    most.set(key, Math.max(most.get(key) ?? 0, patternBuses(p, stopIds, saved.stationOf, c.period)));
  }
  return totalDepartures([...most.values()]) === totalDepartures(Object.values(leaving));
}
