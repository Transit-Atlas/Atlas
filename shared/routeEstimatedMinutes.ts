import type { ShapeProperties } from './cardTypes';
import { allStretches } from './measuringStop';

/**
 * CIV-6221: the clock times, as minutes after midnight, that a route's rows say Atlas worked out (feeds that time only some stops):
 * what the rows' own edges and measuring-stop spans name (PeriodEdge.est, RouteDepartureSpan.est). The route card marks exactly
 * these "about" and the MCP's route_frequency reads the same set, so the card and the MCP never disagree on which times were
 * worked out. Pass the card's rows (no corridors).
 */
export function routeEstimatedMinutes(rows: readonly ShapeProperties[]): number[] {
  const minutes = new Set<number>();
  const take = (est: readonly number[] | undefined) => { for (const m of est ?? []) minutes.add(m); };
  for (const p of rows) {
    const stretches = allStretches(p as never);
    const edges = [p.stretchPeriodEdge, p.rowPeriodEdge, (p as { rowMeasuringStopEdge?: ShapeProperties['rowPeriodEdge'] }).rowMeasuringStopEdge, p.rowSubstituteEdge, ...stretches.map(t => (t as { edge?: ShapeProperties['rowPeriodEdge'] }).edge)];
    for (const byPeriod of edges) for (const edge of Object.values(byPeriod ?? {})) take((edge as { est?: readonly number[] } | undefined)?.est);
    for (const stretch of stretches) take((stretch as { span?: { est?: readonly number[] } }).span?.est);
  }
  return [...minutes];
}
