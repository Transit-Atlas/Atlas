/**
 * CIV-3885 (refactor P4-b): stamps each direction's route card headline onto its features, in the agency JSON only (tiles
 * never carry it: pickTileRouteProperties keeps a whitelist). The headline is what the card works out itself
 * (directionReadings(...).headlineIn, shared/routeCardRows.ts): the Shared stretch figure and its late start or early
 * end, or null where the card has no line. It is worked out under the card's default view (no frequency filter, no night
 * view) on features read as the app loads an agency (normalizeRouteFilterFeatures), for the card the app builds for that
 * route, day and period (buildCurrentRoute), so the card reads the stamp (stampedHeadline, CIV-3886) and gets the figure it
 * would have worked out. The same value goes on every feature of the direction for the day.
 */
import { TIME_PERIODS } from '../shared/config.js';
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize.js';
import type { RouteProperties } from '../shared/routeProperties.js';
import type { ShapeProperties, TimePeriod } from '../shared/cardTypes.js';
import { buildCurrentRoute } from '../shared/routeCardRoute.js';
import { buildDirectionGroups, routeDirectionOverrides } from '../shared/routeCardDirectionGroups.js';
import { buildRouteCardModel, directionReadings } from '../shared/routeCardRows.js';
import { buildRouteFacts } from '../shared/routeFacts.js';
import { dirIdNum } from '../shared/routeCardTrunk.js';

export type DirectionReadingStamp = NonNullable<RouteProperties['directionReading']>;

/** An agency's per-route direction overrides, as its config has them (keyed by route short name). */
export interface DirectionOverrideConfig {
  directionLabels?: Record<string, Record<string, string>>;
  directionHeadsigns?: Record<string, Record<string, string>>;
}

type StampFeature = { type: string; properties: Record<string, unknown> | null | undefined; geometry?: unknown };

const STAMPED_PERIODS = TIME_PERIODS.map(p => p.key as TimePeriod);
const STAMP_INDEX = '__directionStampIndex';

/** Stamps `directionReading` on the route features of one agency (in place); returns how many features carry it. */
export function stampDirectionReadings(features: StampFeature[], slug: string, config: DirectionOverrideConfig = {}): { stamped: number; skippedRoutes: number; firstError?: string } {
  // The app works on its own loaded copy of the agency file; so do we, and the file's rows stay as they were.
  const copies = features.map(f => ({ ...f, properties: { ...(f.properties ?? {}) } })) as unknown as GeoJSON.Feature[];
  normalizeRouteFilterFeatures(copies as never);
  // A feature can sit on more than one card (a lettered family folds 54, 54A and 54B into each one's card, period by
  // period), but carries one stamp. Each card's reading for the feature's direction is noted here, and a period where the
  // cards disagree (or one leaves it to the card) is left unstamped, so every card works it out itself (CTA 54B midday).
  copies.forEach((f, i) => { (f.properties as Record<string, unknown>)[STAMP_INDEX] = i; });
  const readBy = new Map<number, Map<string, Set<string>>>();
  const note = (props: unknown, period: string, value: string) => {
    const i = (props as Record<string, unknown>)[STAMP_INDEX];
    if (typeof i !== 'number') return;
    const byPeriod = readBy.get(i) ?? readBy.set(i, new Map()).get(i)!;
    (byPeriod.get(period) ?? byPeriod.set(period, new Set()).get(period)!).add(value);
  };
  const agencies = [{ slug, directionLabels: config.directionLabels, directionHeadsigns: config.directionHeadsigns }];

  const days = [...new Set(copies.map(f => (f.properties as { day?: string }).day))].filter(d => d !== undefined) as string[];
  let stamped = 0;
  let skippedRoutes = 0;
  let firstError: string | undefined;
  const pending: Array<{ index: number; own: DirectionReadingStamp | undefined }> = [];
  for (const day of days.length ? days : [undefined]) {
    const dayFeatures = copies
      .map((feature, index) => ({ feature, index }))
      .filter(({ feature }) => { const p = feature.properties as unknown as ShapeProperties; return p.routeId && (p.day === undefined || p.day === day); });
    const layers = { [slug]: { type: 'FeatureCollection', features: dayFeatures.map(d => d.feature) } as GeoJSON.FeatureCollection };
    const byKey = new Map<string, number[]>();
    for (const { feature, index } of dayFeatures) {
      const p = feature.properties as unknown as ShapeProperties;
      if (p.day !== day) continue; // a day-less row reads on every day but is stamped with its own route's card
      const key = buildRouteFacts({ ...p, agencySlug: slug } as ShapeProperties).key; // the card's own key: buildCurrentRoute adds the agency to every row
      (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(index);
    }
    for (const [key, indices] of byKey) {
      const perDirection = new Map<number, DirectionReadingStamp>();
      try {
        for (const period of STAMPED_PERIODS) {
          const currentRoute = buildCurrentRoute(key, layers, (day ?? undefined) as never, period);
          if (!currentRoute) throw new Error('no card');
          const { directionLabels, directionHeadsigns } = routeDirectionOverrides(agencies, slug, currentRoute.routeShortName);
          const groupsFor = (p: TimePeriod) => buildDirectionGroups(currentRoute, p, directionLabels, directionHeadsigns);
          const readings = directionReadings({
            directions: currentRoute.directions,
            agencyFeatures: copies, // the app's agency file: every day's rows, as nonCorridorLayers[slug].features
            maxHeadway: Infinity,
            nightView: false,
            groupsFor,
          });
          // A period the card reads from only the rows that run part of it (its part-period groups, new groups not among
          // the direction's own) is left unstamped, so the card works it out as it does today: the stamp reads the whole
          // direction and would give another line (metrostlouis 20006 Saturday late, santa-cruz-metro 35B Saturday AM).
          const groups = groupsFor(period);
          const card = buildRouteCardModel({
            routeShortName: currentRoute.routeShortName, routeLongName: currentRoute.routeLongName, directions: currentRoute.directions,
            directionGroups: groups, agencyFeatures: copies, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
          });
          if (card.displayGroups.some(g => !groups.includes(g))) {
            for (const d of currentRoute.directions) note(d, period, 'card');
            continue;
          }
          for (const d of currentRoute.directions) {
            const r = readings.headlineIn(dirIdNum(d.directionId), period as never);
            note(d, period, JSON.stringify(r ? { headway: r.headway, ...(r.edge ? { edge: r.edge } : {}) } : null));
          }
          for (const index of indices) {
            const dir = dirIdNum((copies[index].properties as unknown as ShapeProperties).directionId);
            const reading = readings.headlineIn(dir, period as never);
            const entry = perDirection.get(dir) ?? {};
            perDirection.set(dir, { ...entry, [period]: reading ? { headway: reading.headway, ...(reading.edge ? { edge: reading.edge } : {}), ...(reading.words ? { words: reading.words } : {}) } : null });
          }
        }
      } catch (e) {
        firstError ??= `${key}: ${e instanceof Error ? e.stack : e}`;
        skippedRoutes++; // no stamp: the card works the figure out itself, as it does for a release without one
        continue;
      }
      for (const index of indices) pending.push({ index, own: perDirection.get(dirIdNum((copies[index].properties as unknown as ShapeProperties).directionId)) });
    }
  }
  // Written once every card has been read, so a period another card reads differently is known before any stamp is set.
  for (const { index, own } of pending) {
    const props = features[index].properties;
    if (!props) continue;
    props.directionReading = own
      ? Object.fromEntries(Object.entries(own).filter(([period]) => (readBy.get(index)?.get(period)?.size ?? 0) <= 1)) as DirectionReadingStamp
      : undefined;
    stamped++;
  }
  return { stamped, skippedRoutes, firstError };
}

