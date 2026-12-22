import type { ShapeProperties, TimePeriod } from './cardTypes';
import { allStretches, rowCardPeriodEdge } from './measuringStop';
import { periodEdgeText } from './effectiveHeadway';
import { edgeHasTimes } from './periodEdge';
import type { PeriodEdge } from './periodEdgeWords';
import type { PeriodKey } from './config';

type Edge = PeriodEdge | undefined;

/**
 * CIV-6221: which clock times in one line of a route card's words are ones Atlas worked out, as minutes after midnight. The
 * words are matched to the edges that wrote them (the rows' card, measuring-stop, last-stop, stretch and substitute edges for the
 * period); the times are those every such edge names in its `est`, so a time is marked only where the edge that wrote this very
 * text is flagged, never because the same minutes are flagged on another edge of the route. Words no edge wrote name none. The
 * route card marks these "about"; the MCP's route_frequency asks the same function, so card and MCP agree. Pass the card's rows.
 */
export function estimatedMinutesOfCardText(rows: readonly ShapeProperties[], period: TimePeriod, text: string): readonly number[] | undefined {
  if (period === 'all') return undefined;
  const key = period as PeriodKey;
  const shown = text.replace(/\u00a0/g, ' ');
  const wrote = (e: Edge): e is PeriodEdge => e != null && edgeHasTimes(e) && [periodEdgeText(e), periodEdgeText({ ...e, partOfRoute: true })].some(t => t.replace(/\u00a0/g, ' ') === shown);
  let named: number[] | undefined;
  for (const p of rows) {
    const stretches = allStretches(p as never);
    const edges: Edge[] = [
      rowCardPeriodEdge(p as never, key), rowCardPeriodEdge(p as never, key, { substitute: true }),
      p.stretchPeriodEdge?.[key], p.rowPeriodEdge?.[key], (p as { rowMeasuringStopEdge?: ShapeProperties['rowPeriodEdge'] }).rowMeasuringStopEdge?.[key], p.rowSubstituteEdge?.[key],
      ...stretches.map(t => (t as { edge?: ShapeProperties['rowPeriodEdge'] }).edge?.[key]),
    ];
    for (const e of edges.filter(wrote)) named = named ? named.filter(m => e.est?.includes(m)) : [...(e.est ?? [])];
  }
  return named?.length ? named : undefined;
}

/** CIV-6221: the clock times a route's measuring-stop spans (a direction's last at its line stop) name as worked out (RouteDepartureSpan.est). */
export function routeSpanEstimatedMinutes(rows: readonly ShapeProperties[]): number[] {
  const out = new Set<number>();
  for (const p of rows) for (const s of allStretches(p as never)) for (const m of (s as { span?: { est?: readonly number[] } }).span?.est ?? []) out.add(m);
  return [...out];
}

/** CIV-6221: what route_frequency reads of a route's worked-out times: `all` where every time at the stops it reads was (older files with no per-time flags), the spans' minutes, and the minutes of one card line's words. */
export type RouteEstimates = {
  all: boolean;
  spans: readonly number[];
  ofLine: (period: TimePeriod, text: string) => readonly number[] | false;
};
