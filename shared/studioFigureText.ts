// CIV-4800 (#1508, Ryan picked 1): a time of day's before and after figures in the route card's words, read by Studio's
// Schedules and Fleet pages and by the MCP's schedule_changes, so the two never give different figures for one comparison.
import type { PeriodKey } from './config';
import { headwayAmount, headwayEvery } from './headwayText';
import { MISSING_VALUE } from './missingValue';
import { periodEdgeText } from './effectiveHeadway';
import type { StudioRouteDay } from './studioBeforeAfter';
import { headlineEdge } from './partwayEdge';

/**
 * A time of day's figure: the route card's own words where the period starts late or ends early ("every 15 min from 10:12
 * AM", periodEdgeText; CIV-1806), else the map's frequency.
 */
export function periodFigureText(d: StudioRouteDay | null, k: PeriodKey): string {
  if (!d) return MISSING_VALUE;
  const edge = d.edge?.[k];
  // CIV-5882: a slow start reads as the headline words it ("every 15 min from 6:38 AM").
  return edge ? periodEdgeText(headlineEdge(edge)) : headwayAmount(d.headway[k]);
}
/**
 * A time of day's figure on both sides in one format (CIV-1922: "every 10 min until 7:32 PM" beside "15 min"): where either
 * side starts late or ends early, both read in the route card's words ("every 15 min"); otherwise both are the map's
 * frequency.
 */
export function pairFigures(b: StudioRouteDay | null, a: StudioRouteDay | null, k: PeriodKey): { before: string; after: string } {
  if (!b?.edge?.[k] && !a?.edge?.[k]) return { before: periodFigureText(b, k), after: periodFigureText(a, k) };
  const side = (d: StudioRouteDay | null) => (!d ? MISSING_VALUE : d.edge?.[k] ? periodFigureText(d, k) : d.headway[k] != null ? headwayEvery(d.headway[k]) : MISSING_VALUE);
  return { before: side(b), after: side(a) };
}
