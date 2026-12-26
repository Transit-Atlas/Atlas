import type { ShapeProperties } from './cardTypes';
import { allStretches } from './measuringStop';
import type { PeriodEdge } from './periodEdgeWords';

/**
 * CIV-6523: the clock times in an edge's words that Atlas worked out, as minutes after midnight (the edge's `est`), or none. Each
 * card line takes this from the very edge that wrote its words, so a time is marked "about" only where that edge is flagged, never
 * because another edge with the same words is. The route card, the route lists, Studio's Live card and the MCP's route_frequency
 * all read the line's own `estimated`; nothing matches a line to an edge by its words.
 */
export function estimatedOfEdge(edge: Pick<PeriodEdge, 'est'> | null | undefined): readonly number[] | undefined {
  return edge?.est?.length ? edge.est : undefined;
}

/** CIV-6221: the clock times a route's measuring-stop spans (a direction's last at its line stop) name as worked out (RouteDepartureSpan.est). */
export function routeSpanEstimatedMinutes(rows: readonly ShapeProperties[]): number[] {
  const out = new Set<number>();
  for (const p of rows) for (const s of allStretches(p as never)) for (const m of (s as { span?: { est?: readonly number[] } }).span?.est ?? []) out.add(m);
  return [...out];
}

/** CIV-6221: what route_frequency reads of a route's worked-out times: `all` where every time at the stops it reads was (older files with no per-time flags), and the spans' minutes. A card line's own minutes are its `estimated`. */
export type RouteEstimates = {
  all: boolean;
  spans: readonly number[];
};

/** CIV-6523: a shared line's `estimated`, from the edge that wrote its words. */
export const estimatedFrom = (edge: Parameters<typeof estimatedOfEdge>[0]): { estimated?: readonly number[] } => {
  const estimated = estimatedOfEdge(edge);
  return estimated ? { estimated } : {};
};
