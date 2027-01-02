/**
 * CIV-7566: keeps only the marks (stopUneven) a stop card line gives a range or its trips for. Most marks sit under a line that already has words, a range
 * or a slower number, and with them the stop-times file grew 4 to 6%; without them it grows 1 to 2%. Each mark's stop is read as its card reads it
 * (buildStopRoutes), on features as the app loads them. A mark two rows could answer to is kept on both.
 * A row with no line there keeps the mark of its own buses too: CIV-6243 brings such lines back, and without it one would give a number for buses that
 * come unevenly (Harrisburg 12 to Target, midday: 10:00, 10:45, 2:15 and 2:55 as "every 98 min").
 */
import { PERIOD_KEYS, type PeriodKey } from '../shared/config.js';
import type { ShapeProperties } from '../shared/cardTypes.js';
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize.js';
import { buildRouteFacts } from '../shared/routeFacts.js';
import { buildStopRoutes } from '../shared/stopRoutes.js';
import type { UnevenAtStop, UnevenStops } from '../shared/unevenStops.js';

type Feature = { type?: string; geometry?: unknown; properties?: Record<string, unknown> | null };
const KINDS = ['own', 'toward'] as const;

/** Takes the unused marks off the features (in place); returns how many were there and how many are kept. */
export function keepUsedUneven(features: readonly Feature[], slug: string): { marks: number; kept: number } {
  const copies = features.map(f => ({ type: 'Feature', geometry: null, properties: { ...(f.properties ?? {}) } }));
  normalizeRouteFilterFeatures(copies as never);
  // One card entry per route name and day, as the stop card groups its rows.
  const cards = new Map<string, number[]>();
  copies.forEach(({ properties }, i) => {
    const p = properties as unknown as ShapeProperties;
    if (!p.routeId || (p as { stopId?: string }).stopId != null) return;
    const key = JSON.stringify([buildRouteFacts(p, slug).shortName, p.day ?? null]);
    cards.set(key, [...(cards.get(key) ?? []), i]);
  });
  const total = { marks: 0, kept: 0 };
  for (const rows of cards.values()) {
    const marked = rows.filter(i => features[i].properties?.stopUneven != null);
    if (marked.length === 0) continue;
    const layer = { [slug]: { type: 'FeatureCollection', features: rows.map(i => copies[i]) } } as unknown as Record<string, GeoJSON.FeatureCollection>;
    const routes = { [slug]: new Set(rows.map(i => String(copies[i].properties.routeId))) };
    const all = new Map(marked.map(i => [i, features[i].properties!.stopUneven as UnevenStops])), used = new Map<number, UnevenStops>();
    for (const stopId of new Set([...all.values()].flatMap(stops => Object.keys(stops)))) {
      for (const period of PERIOD_KEYS as readonly PeriodKey[]) {
        const here = marked.filter(i => KINDS.some(kind => all.get(i)![stopId]?.[kind]?.[period]));
        if (here.length === 0) continue;
        const lines = buildStopRoutes({ siblingIdsByAgency: { [slug]: new Set([stopId]) }, routesByAgency: routes, layers: layer, day: String(copies[here[0]].properties.day), period })
          .flatMap(route => route.branches);
        for (const i of here) {
          const p = copies[i].properties as unknown as ShapeProperties, mark = all.get(i)![stopId];
          const line = lines.filter(l => l.headsign === (p.headsign ?? null) && Number(l.directionId) === Number(p.directionId ?? 0));
          for (const kind of KINDS) {
            const range = mark[kind]?.[period];
            if (!range) continue;
            total.marks++;
            const read = line.some(l => l.uneven === 'no number' || (l.uneven != null && l.uneven.longest === range.longest));
            if (!read && !(kind === 'own' && line.length === 0)) continue;
            total.kept++;
            const stops = used.get(i) ?? used.set(i, {}).get(i)!;
            ((stops[stopId] ??= {} as UnevenAtStop)[kind] ??= {})[period] = range;
          }
        }
      }
    }
    for (const i of marked) {
      const stops = used.get(i);
      if (stops) features[i].properties!.stopUneven = stops; else delete features[i].properties!.stopUneven;
    }
  }
  return total;
}
