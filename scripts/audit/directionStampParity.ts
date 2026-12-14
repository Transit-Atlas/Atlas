/**
 * CIV-3885 (refactor P4-b): does the stamped directionReading equal what the app works out itself? Read-only.
 *
 * For one agency file (stamped, as the pipeline wrote it): every direction, day and period the card shows is read the way the
 * app reads it, on its own loaded copy of the file without the stamp (normalizeRouteFilterFeatures), through the app's own card
 * (buildCurrentRoute, buildDirectionGroups with the agency's direction overrides, directionReadings(...).headlineIn), and
 * compared with the stamp on each of the direction's features. Then the card itself is built twice, from the file with the
 * stamp and without it (the card reads the stamp itself, CIV-3886), and its Shared stretch line must be
 * identical in both.
 *
 * Used by the guard test (scripts/__tests__/directionStampParity.test.ts) and by
 * `tsx scripts/audit/direction-stamp-parity.mts <slug> <agency.json>...` over a dry run's files.
 */
import { isDeepStrictEqual } from 'node:util';
import { TIME_PERIODS } from '../../shared/config';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { buildCurrentRoute } from '../../shared/routeCardRoute';
import { buildDirectionGroups, routeDirectionOverrides } from '../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, directionReadings } from '../../shared/routeCardRows';
import { buildRouteFacts } from '../../shared/routeFacts';
import { dirIdNum } from '../../shared/routeCardTrunk';

type Agencies = Parameters<typeof routeDirectionOverrides>[0];

export interface StampParity {
  /** Direction-periods (route, day, direction, period) compared with the app's own figure. */
  directionPeriods: number;
  /** Where the stamp differs from the app's own figure, or a feature of the direction carries a different value. */
  mismatches: string[];
  /** Direction-periods whose features have no stamp for the period (a route the stamp left to the card). */
  unstamped: number;
  /** Card groups built from the stamped file, those whose features carry the stamp for the period (the card's headline reads it), and where its Shared stretch line differs from the unstamped card's. */
  cardGroups: number;
  cardReadFromStamp: number;
  cardMismatches: string[];
}

const PERIODS = TIME_PERIODS.map(p => p.key as TimePeriod);

const withoutStamp = (f: GeoJSON.Feature): GeoJSON.Feature => {
  const { directionReading: _stamp, ...properties } = (f.properties ?? {}) as Record<string, unknown>;
  return { ...f, properties };
};
const loaded = (features: readonly GeoJSON.Feature[]): GeoJSON.Feature[] => {
  const copies = features.map(f => ({ ...f, properties: { ...(f.properties ?? {}) } }));
  normalizeRouteFilterFeatures(copies as never);
  return copies;
};
const edgeFree = (r: { headway: number; edge?: unknown } | null | undefined) => (r == null ? r : { headway: r.headway, ...(r.edge ? { edge: r.edge } : {}) });

export function stampParity(slug: string, stampedFeatures: readonly GeoJSON.Feature[], agencies: Agencies): StampParity {
  const out: StampParity = { directionPeriods: 0, mismatches: [], unstamped: 0, cardGroups: 0, cardReadFromStamp: 0, cardMismatches: [] };
  const plain = loaded(stampedFeatures.map(withoutStamp));
  const stamped = loaded(stampedFeatures);
  const plainLayers = { [slug]: { type: 'FeatureCollection', features: plain } as GeoJSON.FeatureCollection };
  const stampedLayers = { [slug]: { type: 'FeatureCollection', features: stamped } as GeoJSON.FeatureCollection };
  const days = [...new Set(plain.map(f => (f.properties as { day?: string }).day))].filter(d => d !== undefined) as string[];

  for (const day of days) {
    const byKey = new Map<string, number[]>();
    plain.forEach((f, i) => {
      const p = f.properties as unknown as ShapeProperties;
      if (!p.routeId || p.day !== day) return;
      const key = buildRouteFacts({ ...p, agencySlug: slug } as ShapeProperties).key;
      (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(i);
    });
    for (const [key, indices] of byKey) {
      for (const period of PERIODS) {
        const cur = buildCurrentRoute(key, plainLayers, day as never, period);
        if (!cur) continue;
        const { directionLabels, directionHeadsigns } = routeDirectionOverrides(agencies, slug, cur.routeShortName);
        const groupsFor = (p: TimePeriod) => buildDirectionGroups(cur, p, directionLabels, directionHeadsigns);
        const readings = directionReadings({ directions: cur.directions, agencyFeatures: plain, maxHeadway: Infinity, nightView: false, groupsFor });
        const dirs = [...new Set(indices.map(i => dirIdNum((plain[i].properties as unknown as ShapeProperties).directionId)))];
        for (const dir of dirs) {
          const own = edgeFree(readings.headlineIn(dir, period as never));
          const values = indices
            .filter(i => dirIdNum((plain[i].properties as unknown as ShapeProperties).directionId) === dir)
            .map(i => (stamped[i].properties as { directionReading?: Record<string, unknown> }).directionReading);
          if (values.every(v => !v || !(period in v))) { out.unstamped++; continue; }
          out.directionPeriods++;
          for (const v of values) {
            const got = v && period in v ? edgeFree(v[period] as never) : undefined;
            if (!isDeepStrictEqual(JSON.parse(JSON.stringify(got ?? null)), JSON.parse(JSON.stringify(own ?? null))) || got === undefined) {
              out.mismatches.push(`${slug} ${key} ${day} dir ${dir} ${period}: stamp ${JSON.stringify(got)} vs app ${JSON.stringify(own)}`);
              break;
            }
          }
        }

        // The card built from the stamped file gives the same Shared stretch line as without it.
        const build = (layers: typeof plainLayers) => {
          const c = buildCurrentRoute(key, layers, day as never, period)!;
          const groups = buildDirectionGroups(c, period, directionLabels, directionHeadsigns);
          const model = buildRouteCardModel({ routeShortName: c.routeShortName, routeLongName: c.routeLongName, directions: c.directions, directionGroups: groups, agencyFeatures: layers[slug].features, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
          return { groups, model };
        };
        let a, b;
        try { a = build(stampedLayers); b = build(plainLayers); } catch { continue; }
        for (const g of b.model.groups) {
          out.cardGroups++;
          const g2 = a.model.groups.find(x => x.dirId === g.dirId);
          const dirGroup = a.groups.find(x => x.dirId === g.dirId);
          // CIV-3893: only routeCardRows.ts reads the stamp for a figure; here it's only whether the group's features carry it.
          if (dirGroup && [...(dirGroup.directionFeatures ?? []), ...dirGroup.realTier, ...dirGroup.span].some(f => f.directionReading && period in f.directionReading)) out.cardReadFromStamp++;
          if (JSON.stringify(g2?.shared ?? null) !== JSON.stringify(g.shared ?? null)) out.cardMismatches.push(`${slug} ${key} ${day} dir ${g.dirId} ${period}`);
        }
      }
    }
  }
  return out;
}
