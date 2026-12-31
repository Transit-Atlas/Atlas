/**
 * CIV-6221: which of a row's published clock times are ones Atlas worked out between a trip's timed stops (the feed times only
 * some stops; pipeline/transforms/interpolate-untimed-stops.ts). Every edge a card or the MCP words ("every 29 min until
 * 8:04 PM"), and every stop's own first and last departure, gets the minutes among its times that are estimated: `est` on a
 * PeriodEdge, `est` on a stop-edges entry. Read from the departures at the stop the edge was read at, so a time that one
 * pattern's timed trip and another's estimated trip share is not marked. Written only where there is one; a feed with none
 * publishes none of it.
 */
import { PERIOD_KEYS, type PeriodKey } from '../shared/rules/periods.js';
import { edgeClockMinutes, type PeriodEdge } from '../shared/periodEdge.js';
import { allStretches, directionStretch, rowOwnStop, tailStretches } from '../shared/measuringStop.js';
import type { RouteDepartureSpan } from '../shared/routeProperties.js';
import type { StopLeavingValues } from '../shared/stopLeavingValues.js';
import type { StopEdgesByPeriod } from '../shared/stopEdges.js';

/** group key -> stop -> minute -> whether every departure at that minute was estimated (stopDepartureIndex's estimatedDeps). */
export type EstimatedDeps = ReadonlyMap<string, ReadonlyMap<string, ReadonlyMap<number, boolean>>>;

type Props = Record<string, unknown>;
type EdgeMap = Partial<Record<PeriodKey, PeriodEdge>>;

/** The minutes among `times` that are estimated at the stop; empty where none. */
function estimatedAmong(minutes: ReadonlyMap<number, boolean> | undefined, times: readonly number[]): number[] {
  if (!minutes) return [];
  return [...new Set(times)].filter(t => minutes.get(t) === true);
}

/** Sets or clears an edge's est from the departures at the stop it was read at. */
function markEdge(edge: PeriodEdge | undefined, minutes: ReadonlyMap<number, boolean> | undefined): void {
  if (!edge || typeof edge !== 'object') return;
  const est = estimatedAmong(minutes, edgeClockMinutes(edge));
  if (est.length > 0) edge.est = est;
  else delete edge.est;
}

/**
 * Annotates one route row's published edges, in place. `group` is its route-direction-day key and `headsignGroup` its
 * destination's (with the headsign), the two keys stopDepartureIndex's estimatedDeps holds.
 */
export function annotateRowEstimated(p: Props, estimatedDeps: EstimatedDeps, group: string, headsignGroup: string | null): void {
  const byGroup = estimatedDeps.get(group);
  const byHeadsign = headsignGroup ? estimatedDeps.get(headsignGroup) : undefined;
  if (!byGroup && !byHeadsign) return;
  type Stretch = { refStop?: string; edge?: EdgeMap; span?: RouteDepartureSpan };
  type Meta = { stretchMeta?: { main?: Stretch | null; tails?: Stretch[] } | null; stretchRole?: 'main' | 'tail' | null; stretchIndex?: number | null };
  const meta = p as Meta;
  // The direction's stretches: each edge is read at its stretch's measuring stop, over the direction's trips.
  const stretchStop = (stretch: 'main' | number | undefined) => (stretch == null || stretch === 'main' ? directionStretch<Stretch>(meta)?.refStop : tailStretches<Stretch>(meta)[stretch]?.refStop);
  for (const edge of Object.values((p.stretchPeriodEdge as Record<string, PeriodEdge & { stretch?: 'main' | number }> | undefined) ?? {})) {
    const stop = stretchStop(edge.stretch);
    markEdge(edge, stop ? byGroup?.get(stop) : undefined);
  }
  for (const stretch of allStretches<Stretch>(meta)) {
    const minutes = stretch.refStop ? byGroup?.get(stretch.refStop) : undefined;
    for (const edge of Object.values(stretch.edge ?? {})) markEdge(edge, minutes);
    // The stretch's first and last departure at its measuring stop (route_frequency's lastAtLineStop).
    const span = stretch.span;
    if (span) {
      const est = estimatedAmong(minutes, [span.first, span.last].filter((t): t is number => t != null));
      if (est.length > 0) span.est = est;
      else delete span.est;
    }
  }
  // CIV-6523: a piece's tail reading ("every 28 min until 12:48 AM") words the same kind of edge, read at the piece's reference stop
  // over the direction's trips, so it names the estimated minutes among its own times the same way. Absent where none is.
  for (const piece of (p.pieceReadings as { pieces?: Array<{ refStop?: string; periods?: Partial<Record<PeriodKey, { t: string } & PeriodEdge>> }> } | undefined)?.pieces ?? []) {
    const minutes = piece.refStop ? byGroup?.get(piece.refStop) : undefined;
    for (const treatment of Object.values(piece.periods ?? {})) if (treatment?.t === 'tail') markEdge(treatment, minutes);
  }
  // The row's own readings, over its destination's trips.
  const rowStop = (p.rowPeriodEdgeStop as string | undefined);
  for (const edge of Object.values((p.rowPeriodEdge as EdgeMap | undefined) ?? {})) markEdge(edge, rowStop ? byHeadsign?.get(rowStop) : undefined);
  const ref = rowOwnStop(meta as never);
  for (const edge of Object.values((p.rowMeasuringStopEdge as EdgeMap | undefined) ?? {})) markEdge(edge, ref ? byHeadsign?.get(ref) : undefined);
  for (const edge of Object.values((p.rowSubstituteEdge as Record<string, PeriodEdge & { stop?: string }> | undefined) ?? {})) markEdge(edge, edge.stop ? byHeadsign?.get(edge.stop) : undefined);
  // CIV-7591: and the stop card's copy at stops where some of the row's buses end.
  const leaving = Object.entries((p.stopLeavingValues as Record<string, StopLeavingValues> | undefined) ?? {}).flatMap(([id, v]) => (v.edges ? [[id, v.edges] as const] : []));
  for (const [stopId, entry] of [...Object.entries((p.stopPeriodEdges as Record<string, StopEdgesByPeriod> | undefined) ?? {}), ...leaving]) {
    const minutes = byHeadsign?.get(stopId);
    for (const pk of PERIOD_KEYS) {
      const span = entry[pk];
      if (span && span[2] > 0) {
        const est = estimatedAmong(minutes, [span[0], span[1]]);
        if (est.length > 0) (entry.est ??= {})[pk] = est;
      }
      // CIV-7590: a stop that takes its measuring stop's times names the ones worked out at this stop.
      const taken = entry.same?.includes(pk) ? (p.rowMeasuringStopEdge as EdgeMap | undefined)?.[pk] : undefined;
      const takenEst = taken ? estimatedAmong(minutes, edgeClockMinutes(taken)) : [];
      if (takenEst.length > 0) (entry.est ??= {})[pk] = takenEst;
      markEdge(entry.ownEdge?.[pk], minutes);
      for (const { instead } of entry.offPace?.[pk] ?? []) if (instead?.t === 'tail') markEdge(instead, minutes);
    }
  }
}

/** Annotates every row in `features`; `keysOf` gives a row's two keys (null: not a route row). */
export function annotateEstimatedEdges(
  features: ReadonlyArray<{ properties: Props }>,
  estimatedDeps: EstimatedDeps | undefined,
  keysOf: (feature: { properties: Props }) => { group: string; headsignGroup: string | null } | null,
): void {
  if (!estimatedDeps || estimatedDeps.size === 0) return;
  for (const feature of features) {
    const keys = keysOf(feature);
    if (keys) annotateRowEstimated(feature.properties, estimatedDeps, keys.group, keys.headsignGroup);
  }
}
