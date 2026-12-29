/**
 * What each agency runs (bus, rail, ferry), from its ranking row. Kept apart from ranking.ts so the agency-name matcher
 * (catalog.ts) can check a mode typed in a name without the two files importing each other (CIV-5279).
 */
import type { IndexedAgency, RankAgency } from '../../shared/mcpStore';
import { modeLabel } from '../../shared/modes';
import { MODE_DEFINITIONS, PEOPLE_MOVER_MODE, RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE } from '../../shared/rules/modes';
import { mayRedistribute } from '../../shared/rules/redistribution';
import { index, setIndex, store } from './state';

/** Mode labels that are rail, from the shared mode list (shared/rules/modes.ts) by the rail-like ids and streetcar. */
export const RAIL_MODE_LABELS = new Set([...RAIL_LIKE_ROUTE_TYPES, ROUTE_TYPE.TRAM, PEOPLE_MOVER_MODE].map(id => modeLabel(id)));

/** The index, or null when it hasn't been built for the current data (mcp/buildIndex.ts). */
export async function agencyIndex(): Promise<IndexedAgency[] | null> {
  if (index == null) setIndex((await store.index())?.filter(a => mayRedistribute(a.slug)) ?? null);
  return index;
}

const FERRY = modeLabel(ROUTE_TYPE.FERRY);
/**
 * What an agency runs, for the bus, rail and ferry filters: rail when every weekday route is rail, ferry when every weekday
 * route is a ferry, else bus. CIV-2025: one train route no longer files an agency under rail (rail is read as ferry is).
 */
export function kindOfAgency(a: Pick<IndexedAgency, 'railRoutes' | 'days'>): 'bus' | 'rail' | 'ferry' {
  const weekday = a.days.Weekday ?? [];
  if (weekday.length === 0) return 'bus';
  return weekday.every(r => r.mode != null && RAIL_MODE_LABELS.has(r.mode)) ? 'rail' : weekday.every(r => r.mode === FERRY) ? 'ferry' : 'bus';
}
/** The ranking list's row for an indexed agency. */
export const rankAgencyOf = (a: IndexedAgency): RankAgency => {
  const occasional = (a.days.Weekday ?? []).flatMap((r, i) => (r.occasional ? [i] : []));
  return { slug: a.slug, name: a.name, region: a.region, country: a.country, partOf: a.partOf, railRoutes: a.railRoutes, weekdayRoutes: a.days.Weekday?.length ?? 0, kind: kindOfAgency(a), ...(occasional.length ? { occasional } : {}) };
};
/**
 * CIV-4523: the mode labels an agency may run, from its ranking row alone (one read on every server). The row tells rail
 * from bus routes, and a ferry-only agency, so those are ruled in or out; every other mode can't be ruled out from it.
 */
export function modesMaybeRun(a: RankAgency): Set<string> {
  const bus = a.weekdayRoutes > a.railRoutes && a.kind !== 'ferry';
  return new Set(MODE_DEFINITIONS.map(m => m.label as string).filter(l =>
    RAIL_MODE_LABELS.has(l) ? a.railRoutes > 0
      : l === modeLabel(ROUTE_TYPE.BUS) || l === modeLabel(ROUTE_TYPE.TROLLEYBUS) ? bus
      : l === modeLabel(ROUTE_TYPE.FERRY) ? a.kind !== 'rail'
      : true));
}

/** The agencies ranking reads, or null when the index hasn't been built. A hosted store gives them ready-made, without any agency's routes. */
export async function rankAgencies(): Promise<RankAgency[] | null> {
  if (store.rankAgencies) return (await store.rankAgencies())?.filter(a => mayRedistribute(a.slug)) ?? null;
  return (await agencyIndex())?.map(rankAgencyOf) ?? null;
}

/** CIV-5279: each agency's mode labels by slug, null where Atlas can't tell (no index built, or no row for it). */
export async function modesByAgency(): Promise<(slug: string) => ReadonlySet<string> | null> {
  const rows = new Map(((await rankAgencies().catch(() => null)) ?? []).map(a => [a.slug, a]));
  return slug => { const a = rows.get(slug); return a ? modesMaybeRun(a) : null; };
}
