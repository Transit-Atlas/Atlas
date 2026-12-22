/**
 * CIV-5078: the tile rules fingerprint hashes what the tile rules do, not their source text. It runs the functions that
 * decide what build-pmtiles bakes into the map tiles (and that the app re-applies to agency JSON at load) over fixed
 * inputs, and hashes their outputs: the prepared route tiles, the overview tiles, the filter and colour readings for every
 * period at every tier limit, and the tile key lists. A comment, a type or a file move leaves it alone; a change to any
 * value a tile gets (or to a rule those functions call, wherever it lives) changes it.
 *
 * Before, it hashed the text and paths of five files, so 15 commits in 30 days were "hash only" updates (CIV-5071 review).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildOverviewRoutes } from '../build-pmtiles';
import { prepareAgencyRouteFeaturesForTiles, type RouteFeatureForTiles } from '../prepareAgencyRoutesForTiles';
import type { Feature } from '../pmtilesFeatures';
import { HEADWAY_TIERS, PERIOD_KEYS } from '../../shared/config';
import { NO_PERIOD_SERVICE_TILE_VALUE, TILE_ROUTE_FLAT_KEY, TILE_ROUTE_SCALAR_KEYS } from '../../shared/pmtilesProps';
import {
  featurePassesHeadwayFilter, routeFilterColourHeadway, routeFilterHeadway, routeFilterTileProps, type HeadwayFilterPeriod,
} from '../../shared/routeHeadwayFilter';
import routeFeatures from '../../src/utils/__tests__/fixtures/ttc-505-routes.json';
import tileFeatures from '../../src/hooks/__tests__/fixtures/route-filter-parity.json';

const PERIODS: HeadwayFilterPeriod[] = ['all', ...PERIOD_KEYS];
const LIMITS = [Infinity, ...HEADWAY_TIERS.map(t => t.max)];

/** Every reading the app and the tile filter take from one feature's tile properties. */
function readings(props: Record<string, unknown>) {
  return PERIODS.flatMap(period => [false, true].map(trunk => [
    routeFilterHeadway(props, period, trunk),
    routeFilterColourHeadway(props, period, trunk),
    LIMITS.map(limit => featurePassesHeadwayFilter(props, period, limit, trunk)),
  ]));
}

/** What the tile rules produce from the fixed inputs. */
function tileRulesBehaviour() {
  const prepared = prepareAgencyRouteFeaturesForTiles(structuredClone(routeFeatures.features) as RouteFeatureForTiles[], 'fixture');
  const tiles = (tileFeatures as Array<Record<string, unknown>>).map(p => routeFilterTileProps(structuredClone(p)));
  // tippecanoe's settings (zoom range, size limits, layer names) shape the tiles too; their lines are the one text read.
  const tippecanoe = readFileSync(join(import.meta.dirname, '../build-pmtiles.ts'), 'utf8')
    .split('\n').filter(line => line.includes('tippecanoe -o')).map(line => line.trim());
  return {
    prepared,
    overview: buildOverviewRoutes(prepared as unknown as Feature[]),
    preparedReadings: prepared.map(f => readings(f.properties ?? {})),
    tiles,
    tileReadings: tiles.map(readings),
    keys: { scalar: TILE_ROUTE_SCALAR_KEYS, flat: TILE_ROUTE_FLAT_KEY.source, noService: NO_PERIOD_SERVICE_TILE_VALUE },
    tippecanoe,
  };
}

/** JSON with sorted keys, and Infinity / NaN kept apart from null. */
function stable(value: unknown): string {
  if (typeof value === 'number' && !Number.isFinite(value)) return JSON.stringify(String(value));
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter(k => (value as Record<string, unknown>)[k] !== undefined)
      .map(k => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The fingerprint of today's tile rules, and the TILE_RULES_VERSION it was taken under. releaseGuard.test.ts checks the
 * pair. When the fingerprint changes, some tile value would change: decide whether TILE_RULES_VERSION needs a bump
 * (older apps or tiles would read it differently) and update both here. A change that leaves it alone needs nothing.
 */
// CIV-6315 adds nt_<period> (a line with no trips of its own in the period): no version bump, since older tiles lack it and
// draw as before, and older apps ignore it.
export const TILE_RULES_PIN = {
  version: 7,
  fingerprint: '970b108f60d2abc55b1236628ab8d475dcdb90834a0a007d6f2d7d1a02ab332b',
};

export function tileRulesFingerprint(): string {
  return createHash('sha256').update(stable(tileRulesBehaviour())).digest('hex');
}
