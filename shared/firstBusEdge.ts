/**
 * CIV-6903 (Strategy, 2026-12-22, on Ryan's CIV-5882 pick): a slow start whose first bus is the day's first, with the steady service
 * right after it, names that bus: "At 7:20 AM, then every 15 min from 7:50 AM" (UGA B, weekday AM peak), never "every 30 min, then
 * every 15 from 7:50 AM", which sounds as if buses run from the start of the part of the day. An edge alone can't tell (oneSlowWait
 * asks only whether another bus could fit before it); the first departure where the edge was read can.
 */
import type { ShapeProperties } from './cardTypes';
import { allStretches, directionStretch, rowStretch, tailStretches } from './measuringStop';
import type { PeriodEdge } from './periodEdge';
import { oneSlowWait } from './periodEdgeWords';

type Span = { first?: number | null } | null | undefined;
type Edges = Partial<Record<string, PeriodEdge & { stretch?: 'main' | number }>> | null | undefined;

/** `before` is the longest wait between the buses ahead of `from`, so a day's first bus exactly that far ahead is the only one. */
function nameFirstBus(edge: PeriodEdge | undefined, span: Span): void {
  if (edge?.from == null || edge.before == null || edge.early || span?.first == null || oneSlowWait(edge)) return;
  const bus = edge.from - edge.before;
  if (Math.abs(bus - span.first) < 1) edge.early = [bus];
}

/** Writes the day's first bus on every edge of a row it opens, each against the first departure at the stop that edge is read at. */
export function nameFirstBuses(p: ShapeProperties): void {
  const each = (edges: Edges, spanOf: (edge: { stretch?: 'main' | number }) => Span) => {
    for (const edge of Object.values(edges ?? {})) if (edge) nameFirstBus(edge, spanOf(edge));
  };
  each(p.stretchPeriodEdge, e => (typeof e.stretch === 'number' ? tailStretches(p)[e.stretch] : directionStretch(p))?.span);
  for (const stretch of allStretches<{ edge?: Edges; span?: Span }>(p as never)) each(stretch.edge, () => stretch.span);
  each(p.rowPeriodEdge, () => p.departureSpan);
  each((p as { rowMeasuringStopEdge?: Edges }).rowMeasuringStopEdge, () => (rowStretch(p) as { span?: Span } | null)?.span);
}
