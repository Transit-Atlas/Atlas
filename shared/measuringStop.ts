/**
 * CIV-3513 (Ryan, 2026-11-30, picked 1: "Build CIV-3513 that way: one shared source for the measuring stop, plus a guard
 * test"): the one place that picks the stop a route's figures are measured at. The pipeline chooses each stretch's
 * reference stop (tripSets: the agency's refStopOverrides, else the stretch's middle stop) and publishes it in stretchMeta;
 * everything that reads a route (map, route card rows and hour chart, notices, Atlas Studio and the MCP) gets the stretch,
 * and so the stop, from here and nowhere else. A guard test (measuringStopGuard) fails if any of them reads stretchMeta's
 * slots itself.
 *
 * - directionStretch: the direction's main stretch, the stop the map grades a direction at and the hour chart counts at
 *   (CIV-3615). Atlas Studio's hour-by-hour figures read here too (CIV-3513).
 * - rowStretch: the stretch a card row stands for (its main or tail slot), whose stop its own values are measured at.
 *
 * Imports only types, so the pipeline, the app, the MCP and tests can all read it.
 */
import type { HeadwayByHour, RouteProperties } from './routeProperties';
import type { PeriodKey } from './config';

type Meta = NonNullable<RouteProperties['stretchMeta']>;
export type MainStretch = NonNullable<Meta['main']>;
export type TailStretch = Meta['tails'][number];

type HasMain<M> = { stretchMeta?: { main?: M | null } | null };
type HasTails<T> = { stretchMeta?: { tails?: T[] } | null };
type HasRole = { stretchRole?: RouteProperties['stretchRole']; stretchIndex?: RouteProperties['stretchIndex'] };

/**
 * CIV-5194 (#1605): the stop a direction row's period times are read at: its main stretch's measuring stop, else the stop its
 * own late start or early end is read at (rowPeriodEdgeStop; Kingston 2, whose rows have no stretches). Null where neither.
 */
export function rowReadStop(p: (HasMain<{ refStop?: string }> & { rowPeriodEdgeStop?: string }) | null | undefined): string | null {
  return directionStretch(p)?.refStop ?? p?.rowPeriodEdgeStop ?? null;
}

/** The direction's main stretch (every feature of a direction carries the same one), or null on data without it. */
export function directionStretch<M = MainStretch>(p: HasMain<M> | null | undefined): M | null {
  return p?.stretchMeta?.main ?? null;
}

/**
 * CIV-4408: the direction's coverage read at its main stretch: the stretch's longest gap in the period, where it runs
 * steadily through it (a figure, not Irregular, and no late start or early end, whose hole its gaps alone would miss);
 * else null.
 */
export function mainStretchCoverage(p: HasMain<MainStretch> | null | undefined, period: PeriodKey): number | null {
  const main = directionStretch(p);
  if (main?.period?.[period] == null || main.noRegular?.includes(period) || main.edge?.[period]) return null;
  return main.maxGap?.[period] ?? null;
}

/** The direction's tails, in order (empty on data without them). */
export function tailStretches<T = TailStretch>(p: HasTails<T> | null | undefined): T[] {
  return p?.stretchMeta?.tails ?? [];
}

/** Every stretch of the direction, main first then tails in order. */
export function allStretches<S>(p: (HasMain<S> & HasTails<S>) | null | undefined): S[] {
  const main = directionStretch(p);
  return [...(main ? [main] : []), ...tailStretches(p)];
}

/** The stretch a main or tail row stands for; null for a variant or data without it. */
export function rowStretch<M = MainStretch, T = TailStretch>(p: (HasMain<M> & HasTails<T> & HasRole) | null | undefined): M | T | null {
  if (p?.stretchRole === 'main') return directionStretch(p);
  if (p?.stretchRole === 'tail') return tailStretches(p)[p.stretchIndex ?? 0] ?? null;
  return null;
}

/**
 * The direction's frequency by hour at its main stretch's stop: the main row carries it in its rows, every other row a copy
 * (CIV-3513). Null on data without it.
 */
export function directionHourly(p: HasMain<Pick<MainStretch, 'rows' | 'hourly'>> | null | undefined): HeadwayByHour | null {
  const main = directionStretch(p);
  return main?.rows?.hourly ?? main?.hourly ?? null;
}
