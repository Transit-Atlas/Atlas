/**
 * A row's own departures in a period (CIV-1074), shared by the pipeline's noOwnServiceByPeriod and the stop card (#1904).
 * Fewer than MIN_OWN_DEPARTURES of its own in a period means the row does not run there itself.
 */
import { MINUTES_PER_DAY, PERIOD_MINUTES, type PeriodKey } from './config.js';

export const MIN_OWN_DEPARTURES = 3;

/** A row's own departures in a period, from its departures per hour; hours past midnight count in late and overnight. */
export function ownDeparturesInPeriod(departuresByHour: Record<string, number>, period: PeriodKey): number {
  const { start, end } = PERIOD_MINUTES[period];
  let n = 0;
  for (const [hour, count] of Object.entries(departuresByHour)) {
    const h = Number(hour) * 60;
    if ((h >= start && h < end) || (h + MINUTES_PER_DAY >= start && h + MINUTES_PER_DAY < end)) n += count;
  }
  return n;
}

/** Whether people can board this row's buses at a stop: not where its trips only arrive, nor where every visit only lets people off. */
export function rowBoardsAt(row: { arriveOnlyStops?: string[]; dropOffOnlyStops?: string[] }, stopId: string): boolean {
  return !row.arriveOnlyStops?.includes(stopId) && !row.dropOffOnlyStops?.includes(stopId);
}

/** #2121: departures (minutes from midnight, past-midnight times allowed) per period, counted as ownDeparturesInPeriod counts hours. */
export function departuresByPeriod(minutes: readonly number[], periods: readonly PeriodKey[]): Partial<Record<PeriodKey, number>> {
  const out: Partial<Record<PeriodKey, number>> = {};
  for (const pk of periods) {
    const { start, end } = PERIOD_MINUTES[pk];
    const n = minutes.filter(m => {
      const t = ((m % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
      return (t >= start && t < end) || (t + MINUTES_PER_DAY >= start && t + MINUTES_PER_DAY < end);
    }).length;
    if (n > 0) out[pk] = n;
  }
  return out;
}

/**
 * #1904: a main or tail row (one that reads its stretch, so the pipeline never marks it noOwnServiceByPeriod) whose own
 * trips don't run in the period. A period whose edge is read on a stretch the row covers counts as run (CIV-1248).
 */
export function stretchRowWithoutOwnTrips(p: {
  stretchRole?: string;
  departuresByHour?: Record<string, number>;
  stretchPeriodEdge?: Partial<Record<PeriodKey, { stretch?: 'main' | number }>>;
  stretchCovers?: ('main' | number)[];
  stopOwnDepartures?: Record<string, Partial<Record<PeriodKey, number>>>;
}, period: PeriodKey, stopIds?: Iterable<string>): boolean {
  if ((p.stretchRole !== 'main' && p.stretchRole !== 'tail') || !p.departuresByHour) return false;
  const edgeStretch = p.stretchPeriodEdge?.[period]?.stretch;
  if (edgeStretch != null && p.stretchCovers?.includes(edgeStretch)) return false;
  // #2121: at a stop, the row's own trips are counted there, not at their origin.
  if (p.stopOwnDepartures && stopIds) {
    const atStops = [...stopIds].filter(id => p.stopOwnDepartures![id] != null).map(id => p.stopOwnDepartures![id][period] ?? 0);
    if (atStops.length > 0) return Math.max(...atStops) < MIN_OWN_DEPARTURES;
  }
  return ownDeparturesInPeriod(p.departuresByHour, period) < MIN_OWN_DEPARTURES;
}

/**
 * CIV-5144 (Ryan, 2026-12-11, picked 1, "1"): a card row is hidden in any period where it has no trips of its own: none of its
 * own trips (its headsign's, stopOwnDepartures) leaves any of its stops in the period (Yakima 2 "to City Hall", a short trip
 * from 6:00 to 6:45 AM on weekdays, showed an empty figure at midday and PM peak). False where the data has no own counts at
 * the row's stops (a row the card builds from a piece, older data), so nothing is hidden on a guess.
 */
export function rowHasNoOwnTrips(p: { stopOrder?: readonly string[]; stopOwnDepartures?: Record<string, Partial<Record<PeriodKey, number>>> }, period: PeriodKey | 'all'): boolean {
  if (period === 'all' || !p.stopOwnDepartures || !p.stopOrder?.length) return false;
  const counted = p.stopOrder.filter(id => p.stopOwnDepartures![id] != null);
  return counted.length > 0 && counted.every(id => (p.stopOwnDepartures![id][period] ?? 0) === 0);
}

/** CIV-5144: a card row value with nothing beside its name: no figure, no words, not limited, not "Irregular". */
export function rowShowsNothing(v: { headway?: number | null; isLimited?: boolean; rowNoRegular?: boolean; edgeText?: string | null; headwayLabel?: string | null }): boolean {
  return v.headway == null && !v.isLimited && !v.rowNoRegular && v.edgeText == null && v.headwayLabel == null;
}
