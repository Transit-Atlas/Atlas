import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * CIV-5794 (Ryan: "why without live on do i see less routes with the same filters than with live on"): the routes the main
 * map's filters keep (frequency, Day, Time, span, mode: useIntervalStats' mapFilteredLayers), by agency, as route short
 * names. Studio's pages draw only these, so the filter pills on screen mean the same thing on every page. An agency whose
 * routes haven't loaded is absent: nothing is filtered for it yet.
 */
export type MapRoutes = Readonly<Record<string, readonly string[]>>;

/** Each agency's routes in the map's filtered layers. */
export function mapRoutesOf(layers: Readonly<Record<string, GeoJSON.FeatureCollection>> | undefined): MapRoutes {
  const out: Record<string, string[]> = {};
  for (const [slug, fc] of Object.entries(layers ?? {})) {
    out[slug] = [...new Set(fc.features.map(f => (f.properties as { routeShortName?: string } | null)?.routeShortName).filter((r): r is string => !!r))].sort();
  }
  return out;
}

/** A stable key for a MapRoutes value, so a report fires only when the routes change. */
export function mapRoutesKey(routes: MapRoutes): string {
  return Object.keys(routes).sort().map(s => `${s}:${routes[s].join(',')}`).join('|');
}

const Ctx = createContext<MapRoutes | null>(null);

export function MapRoutesProvider({ value, children }: { value: MapRoutes | null; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The routes the map's filters keep for one agency, or null where nothing is known (not loaded, or no map). */
export function useMapRoutesFor(slug: string): ReadonlySet<string> | null {
  const all = useContext(Ctx);
  const list = all?.[slug];
  return useMemo(() => (list ? new Set(list) : null), [list]);
}

/** Keeps what's on a route the map's filters keep; everything when nothing is known (null). */
export function onMapRoutes<T>(items: readonly T[], keep: ReadonlySet<string> | null, routeOf: (item: T) => string | null | undefined): T[] {
  if (!keep) return [...items];
  return items.filter(item => { const r = routeOf(item); return r != null && keep.has(r); });
}
