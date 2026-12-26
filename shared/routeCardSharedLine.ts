/** Small readings of a card's Shared stretch line: which agencies show it only where a direction branches, whose buses it counts, and its words. */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { periodEdgeText } from './effectiveHeadway';
import { directionStretch } from './measuringStop';
import { copyPeriodEdge } from './periodEdge';
import type { RouteCardDirectionGroup } from './routeCardDirectionGroups';
import type { CardSharedRow } from './routeCardRowTypes';
import { estimatedOfEdge } from './routeEstimatedMinutes';
import { decodeStopRuns } from './stopRuns';

/**
 * CIV-3965 (Ryan, 2026-12-05, picked 1: "1 but look into 2?"): the agencies whose cards show the Shared stretch line only in a
 * direction that branches. OC Transpo only for now; every agency is CIV-4206.
 */
export const SHARED_LINE_BRANCHING_ONLY_AGENCIES: ReadonlySet<string> = new Set(['octranspo']);
export function sharedLineBranchingOnly(group: RouteCardDirectionGroup): boolean {
  return [...group.realTier, ...(group.directionFeatures ?? [])].some(d => d.agencySlug != null && SHARED_LINE_BRANCHING_ONLY_AGENCIES.has(d.agencySlug));
}

/**
 * CIV-6260: the rows whose buses the Shared stretch line counts, for its name. None where the card's rows have different main
 * stretches: an agency that lists each letter as a route of its own (Richmond's 1, 1A, 1B and 1C) has one per route, and the
 * line's figure is only one of them. A row serving under half the stretch's stops (trunkStopMask) is left out too.
 */
export function rowsOnSharedStretch(rows: ShapeProperties[]): ShapeProperties[] {
  const stretches = new Set(rows.map(d => { const main = directionStretch(d); return main ? `${d.routeId}|${main.refStop}|${main.trips}` : ''; }));
  if (stretches.size !== 1 || stretches.has('')) return [];
  return rows.filter(d => decodeStopRuns(d.trunkStopMask).filter(v => v === 1).length * 2 >= directionStretch(d)!.stops);
}

/** CIV-6523: a shared line's `estimated`, from the edge that wrote its words. */
export const estimatedFrom = (edge: Parameters<typeof estimatedOfEdge>[0]): { estimated?: readonly number[] } => {
  const estimated = estimatedOfEdge(edge);
  return estimated ? { estimated } : {};
};

/** #1888: the shared line's time, where other trips run on past it without serving the stop it is read at, says it is for part of the route, as the lists do. */
export function withPartOfRoute(shared: CardSharedRow, group: RouteCardDirectionGroup, period: TimePeriod): CardSharedRow {
  const edge = period === 'all' ? undefined : (group.directionFeatures ?? group.realTier).map(d => d.stretchPeriodEdge?.[period]).find(e => e?.partOfRoute);
  if (!edge || shared.edgeText !== periodEdgeText(copyPeriodEdge(edge))) return shared;
  return { ...shared, edgeText: periodEdgeText({ ...copyPeriodEdge(edge), partOfRoute: true }) };
}
