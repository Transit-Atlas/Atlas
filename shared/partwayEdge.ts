/**
 * CIV-5966 (Ryan, 2026-12-15, picked 2: "2 and next"): where a route's figure for a part of the day reads Irregular only because
 * its service ends (or starts) partway through, the headline, the route list and Studio say what runs and when it stops, in the
 * card's own words ("every 30 min until 12:58 AM", "every 15 min from 6:38 AM"). The map's colour and filters still count the
 * wait to the end of the part of the day, so they don't change (0 grade changes).
 *
 * The one test every reader asks, read from the release's own fields as the study counted it
 * (Atlas-Internal studies/2026-12-15-civ-5966-service-ends-partway): each direction's main stretch value for the period
 * (stretchMeta.main.period), and its main-stretch edge (stretchPeriodEdge) where service ends (`until`, no `then`) or starts
 * (`from`, no `before`) inside the period, whose `every` is the spacing while it runs.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { tierOfHeadway } from './colors';
import { copyPeriodEdge, type PeriodEdge } from './periodEdge';
import { directionStretch } from './measuringStop';

/** A direction's main-stretch edge for the period when it is a plain end or start (no slower part after or before it). */
function partwayEdgeOf(p: ShapeProperties, period: PeriodKey): PeriodEdge | undefined {
  const e = p.stretchPeriodEdge?.[period] as (PeriodEdge & { stretch?: 'main' | number }) | undefined;
  if (!e?.every || (e.stretch !== undefined && e.stretch !== 'main')) return undefined;
  if (e.until != null && e.then == null) return { until: e.until, every: e.every };
  if (e.from != null && e.before == null) return { from: e.from, every: e.every };
  return undefined;
}

/**
 * The route's words for the period where its figure is set only by service ending or starting partway:
 * an edge whose `every` is the route's slower direction while it runs. Undefined where no direction has such an edge, where the
 * figure while it runs is no faster than the route's figure, or where it is itself past the last tier (still Irregular: the
 * study's 992), or where a direction without an edge runs slower, in another tier. With directions ending at different times, the slower direction's edge, and among equals the
 * latest end (or earliest start): when the route stops (or starts) running.
 */
export function routePartwayEdge(features: readonly ShapeProperties[], period: TimePeriod): PeriodEdge | undefined {
  if (period === 'all') return undefined;
  const k = period as PeriodKey;
  // One row per direction: its main stretch row (the study's pick), else the first row carrying the main stretch.
  const byDirection = new Map<string, ShapeProperties>();
  for (const p of features) {
    if (!directionStretch(p)?.period) continue;
    const dir = String(p.directionId ?? '0');
    if (!byDirection.has(dir) || p.stretchRole === 'main') byDirection.set(dir, p);
  }
  let worstNow = -Infinity, worstRunning = -Infinity;
  let pick: PeriodEdge | undefined;
  for (const p of byDirection.values()) {
    const now = directionStretch(p)?.period?.[k];
    if (now == null) continue;
    const edge = partwayEdgeOf(p, k);
    const running = edge ? edge.every : now;
    worstNow = Math.max(worstNow, now);
    worstRunning = Math.max(worstRunning, running);
    if (edge && (!pick || edge.every > pick.every || (edge.every === pick.every && laterEnd(edge, pick)))) pick = edge;
  }
  if (!pick || !(worstRunning < worstNow) || tierOfHeadway(worstRunning) === 'infrequent') return undefined;
  // The time is the edged direction's: where another direction runs slower all along, in another tier (TransLink 250 Saturday AM
  // peak: every 16 from 7:08 AM one way, every 30 the other), "every 30 min from 7:08 AM" would be wrong, so the row keeps its words.
  if (tierOfHeadway(pick.every) !== tierOfHeadway(worstRunning)) return undefined;
  return copyPeriodEdge({ ...pick, every: worstRunning });
}

/** An end later than the other's (or, for starts, an earlier start); an end wins over a start. */
function laterEnd(a: PeriodEdge, b: PeriodEdge): boolean {
  if (a.until != null) return b.until == null || a.until > b.until;
  return b.until == null && a.from != null && b.from != null && a.from < b.from;
}

