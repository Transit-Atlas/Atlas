/**
 * CIV-6903 (Strategy, 2026-12-22, on Ryan's CIV-5882 pick): a slow start whose first bus is the day's first, with the steady service
 * right after it, names that bus: "At 7:20 AM, then every 15 min from 7:50 AM" (UGA B, weekday AM peak), never "every 30 min, then
 * every 15 from 7:50 AM", which sounds as if buses run from the start of the part of the day. An edge alone can't tell (oneSlowWait
 * asks only whether another bus could fit before it); the first departure where the edge was read can.
 */
import type { ShapeProperties } from './cardTypes';
import type { PeriodKey } from './config';
import { directionStretch, mapStretches, rowStretch, tailStretches } from './measuringStop';
import type { PeriodEdge } from './periodEdge';
import { oneSlowWait } from './periodEdgeWords';

type Span = { first?: number | null } | null | undefined;
type Edge = PeriodEdge & { stretch?: 'main' | number };
type Edges = Partial<Record<string, Edge>>;
type Stretch = { edge?: Edges; span?: Span };

/** `before` is the longest wait between the buses ahead of `from`, so a day's first bus exactly that far ahead is the only one. */
function withFirstBus<E extends PeriodEdge>(edge: E, span: Span): E {
  if (edge.from == null || edge.before == null || edge.early || span?.first == null || oneSlowWait(edge)) return edge;
  const bus = edge.from - edge.before;
  return Math.abs(bus - span.first) < 1 ? { ...edge, early: [bus] } : edge;
}

/** The edges with each day's first bus named, or the same object where none is. */
function namedEdges(edges: Edges, spanOf: (edge: Edge) => Span): Edges {
  let out = edges;
  for (const [period, edge] of Object.entries(edges)) {
    const named = edge && withFirstBus(edge, spanOf(edge));
    if (named !== edge) out = { ...out, [period]: named };
  }
  return out;
}

const namedStretch = (stretch: Stretch): Stretch => {
  const edge = stretch.edge && namedEdges(stretch.edge, () => stretch.span);
  return edge === stretch.edge ? stretch : { ...stretch, edge };
};

/**
 * Names the day's first bus on every edge a row carries, each against the first departure at the stop that edge is read at. Replaces the
 * fields it changes, never the objects in them (the pipeline reads shallow copies of the rows it writes).
 */
export function nameFirstBuses(p: ShapeProperties): void {
  const main = directionStretch(p)?.span;
  const row = p as ShapeProperties & { rowMeasuringStopEdge?: Edges };
  if (p.stretchPeriodEdge) p.stretchPeriodEdge = namedEdges(p.stretchPeriodEdge, e => (typeof e.stretch === 'number' ? tailStretches(p)[e.stretch]?.span : main)) as typeof p.stretchPeriodEdge;
  // A row's own edge is read at its last stop: where the direction is read at another stop, that time is an arrival there, not the first bus
  // (Edmonton 411 toward Bethel, 6:40 AM at the last stop, 6:15 AM where the direction is read).
  const readAt = directionStretch(p)?.refStop;
  if (p.rowPeriodEdge && (readAt == null || readAt === p.rowPeriodEdgeStop)) p.rowPeriodEdge = namedEdges(p.rowPeriodEdge, () => p.departureSpan);
  if (row.rowMeasuringStopEdge) row.rowMeasuringStopEdge = namedEdges(row.rowMeasuringStopEdge, () => (rowStretch(p) as Stretch | null)?.span);
  // The pipeline's stamped headline (CIV-3885) is the main stretch's own edge.
  for (const [period, reading] of Object.entries(p.directionReading ?? {})) {
    const edge = reading?.edge && withFirstBus(reading.edge, main);
    if (reading && edge !== reading.edge) p.directionReading = { ...p.directionReading, [period]: { ...reading, edge } };
  }
  // The card's Shared stretch and branch lines read their own copies (CIV-1959): the trunk's at the main stretch's stop, a branch's at its tail's.
  const readings = p.pieceReadings;
  if (readings) {
    const pieces = readings.pieces.map(piece => {
      const stretch = piece.kind === 'trunk' ? directionStretch(p) : tailStretches(p)[piece.index];
      if (!stretch || stretch.refStop !== piece.refStop) return piece;
      const periods = Object.fromEntries(Object.entries(piece.periods).map(([period, t]) => [period, t?.t === 'tail' ? withFirstBus(t, stretch.span) : t]));
      return Object.entries(periods).some(([period, t]) => t !== piece.periods[period as PeriodKey]) ? { ...piece, periods } : piece;
    });
    if (pieces.some((piece, i) => piece !== readings.pieces[i])) p.pieceReadings = { ...readings, pieces };
  }
  mapStretches(p, s => namedStretch(s as Stretch) as typeof s);
}
