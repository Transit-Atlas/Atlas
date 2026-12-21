/**
 * build-history.ts's current-route loaders: each agency's current route facts from the public Atlas
 * artifact (atlas/{slug}.json), the final data point of every route's history.
 */
import { r2Get } from './r2.js';
import { runWithConcurrency } from './utils.js';
import { representativeRep, historyListLowEnd, historyListLowEndByPeriod } from './historyV2.js';
import { historyRouteKey } from './historyRouteKey.js';
import { routeGradeByPeriod } from '../shared/routeGradeByPeriod.js';
import { historyGeometryForRoute } from './historyGeometry.js';
import { lineStringCoordinatesOrNull } from '../shared/routeGeometry.js';
import type { HeadwayByPeriod } from '../shared/config.js';

type ArtifactFeature = { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> };

/** One route's current facts, as both loaders return them (one shape, not four copies; the copy check baseline lost the pair). */
export interface CurrentHistoryRoute {
  headway: number | null;
  routeLongName?: string;
  routeType?: number | string;
  busSubType?: string;
  headwayByPeriod?: HeadwayByPeriod;
  trunkHeadway?: number;
  trunkHeadwayByPeriod?: HeadwayByPeriod;
  geometry?: number[][];
}

/** The agency's public Atlas artifact, or null when it isn't there. */
async function readArtifact(slug: string): Promise<{ features?: ArtifactFeature[]; directionSplits?: Array<{ base: string; halves: [string, string] }> } | null> {
  const raw = await r2Get(`atlas/${slug}.json`);
  return raw ? JSON.parse(raw) : null;
}

/** A route's names, type and drawn line, read off one of its features. */
function routeFacts(p: Record<string, unknown>, feature: ArtifactFeature): Pick<CurrentHistoryRoute, 'routeLongName' | 'routeType' | 'busSubType' | 'geometry'> {
  return {
    routeLongName: p.routeLongName ? String(p.routeLongName) : undefined,
    routeType: p.routeType as number | string | undefined,
    busSubType: p.busSubType ? String(p.busSubType) : undefined,
    geometry: lineStringCoordinatesOrNull(feature.geometry) ?? undefined,
  };
}

/**
 * The most frequent pattern may be a route with no map shape (a Point). Its bare [lon, lat]
 * is never stored as a line; borrow another shaped pattern of the same route, or store none.
 */
function borrowMissingGeometry(current: Record<string, CurrentHistoryRoute>, features: ArtifactFeature[]): void {
  for (const [routeShortName, route] of Object.entries(current)) {
    route.geometry ??= historyGeometryForRoute(features, routeShortName) ?? undefined;
  }
}

/** Pre-v2 loader (origin/main): the fastest weekday direction-0 pattern's value. Default path. */
async function loadCurrentHeadwaysLegacy(slug: string): Promise<Record<string, CurrentHistoryRoute>> {
  try {
    const fc = await readArtifact(slug);
    if (!fc) return {};
    const current: Record<string, CurrentHistoryRoute & { headway: number }> = {};
    for (const feature of fc.features ?? []) {
      const p = feature.properties;
      if (p?.day !== 'Weekday' || p.directionId !== 0 || p.headway == null) continue;
      const routeShortName = historyRouteKey(p);
      if (!routeShortName) continue;
      const headway = Number(p.headway);
      if (!Number.isFinite(headway)) continue;
      if (!current[routeShortName] || headway < current[routeShortName].headway) {
        // Key order as before (geometry last), so the written history is byte for byte the same.
        const { geometry, ...names } = routeFacts(p, feature);
        current[routeShortName] = { headway, ...names, headwayByPeriod: p.headwayByPeriod as HeadwayByPeriod | undefined, geometry };
      }
    }
    // CIV-555: each route's shared-stretch value from all its Weekday features, for History's "every 8–60".
    const weekdayByRoute: Record<string, Array<Record<string, unknown>>> = {};
    for (const feature of fc.features ?? []) {
      const p = feature.properties;
      const key = p?.day === 'Weekday' ? historyRouteKey(p) : null;
      if (key && current[key]) (weekdayByRoute[key] ??= []).push(p!);
    }
    for (const [routeShortName, route] of Object.entries(current)) {
      // GitHub #1515 (CIV-4851): the map grade per part of the day, as in refresh/historySnapshot.ts.
      route.headwayByPeriod = (routeGradeByPeriod(weekdayByRoute[routeShortName] ?? []) as HeadwayByPeriod | undefined) ?? route.headwayByPeriod;
      const t = historyListLowEnd(weekdayByRoute[routeShortName] ?? []);
      if (t != null && t < route.headway) route.trunkHeadway = t;
      const tp = historyListLowEndByPeriod(weekdayByRoute[routeShortName] ?? [], route.headwayByPeriod);
      if (tp) route.trunkHeadwayByPeriod = tp;
    }
    borrowMissingGeometry(current, fc.features ?? []);
    return current;
  } catch {
    return {};
  }
}

/** CIV-1275: each agency artifact's direction-split merges (#1285), read with its current headways. */
export const artifactDirectionSplits: Record<string, Array<{ base: string; halves: [string, string] }>> = {};

/** v2 loader (ATLAS_HISTORY_V2=1): current route facts from the public Atlas artifact, not the archive baseline. */
async function loadCurrentHeadwaysV2(slug: string): Promise<Record<string, CurrentHistoryRoute>> {
  try {
    const fc = await readArtifact(slug);
    if (!fc) return {};
    artifactDirectionSplits[slug] = fc.directionSplits ?? [];
    const weekdayFeatures: Record<string, Array<Record<string, unknown>>> = {};
    const current: Record<string, CurrentHistoryRoute> = {};
    for (const feature of fc.features ?? []) {
      const p = feature.properties;
      if (p?.day !== 'Weekday') continue;
      const routeShortName = historyRouteKey(p);
      if (!routeShortName) continue;
      (weekdayFeatures[routeShortName] ??= []).push(p);
      if (!current[routeShortName]) {
        current[routeShortName] = { headway: null, ...routeFacts(p, feature) };
      } else {
        current[routeShortName].geometry ??= lineStringCoordinatesOrNull(feature.geometry) ?? undefined;
      }
    }
    // Representative all-day value (the map's), never the fastest pattern. No stamp = no value.
    for (const [key, props] of Object.entries(weekdayFeatures)) {
      const { rep } = representativeRep(props);
      current[key].headway = rep.h ?? null;
      current[key].headwayByPeriod = rep.p;
      if (rep.t != null) current[key].trunkHeadway = rep.t;
      if (rep.tp) current[key].trunkHeadwayByPeriod = rep.tp;
    }
    borrowMissingGeometry(current, fc.features ?? []);
    return current;
  } catch {
    return {};
  }
}

/** Every listed agency's current routes, v2's loader or the legacy one. */
export async function loadAllCurrentHeadways(slugsWithData: string[], v2: boolean): Promise<Record<string, Record<string, CurrentHistoryRoute>>> {
  const currentHeadways: Record<string, Record<string, CurrentHistoryRoute>> = {};
  const headwayTasks = slugsWithData.map(slug => async () => {
    currentHeadways[slug] = await (v2 ? loadCurrentHeadwaysV2(slug) : loadCurrentHeadwaysLegacy(slug));
  });
  const currentDataConcurrency = Number(process.env.HISTORY_CURRENT_DATA_CONCURRENCY ?? 8);
  await runWithConcurrency(
    headwayTasks,
    Number.isInteger(currentDataConcurrency) && currentDataConcurrency > 0 ? currentDataConcurrency : 8,
  );
  return currentHeadways;
}
