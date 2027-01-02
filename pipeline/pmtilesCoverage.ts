import { publicLines, publicNames } from './publicLogNames.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';
export interface CoverageAgency {
  center: [number, number]; // [lat, lon]
  bbox?: [number, number, number, number]; // [s, w, n, e]
}

// Matches the app's fallback bbox padding (shared/config.ts AGENCY_BBOX_PAD).
const FALLBACK_PAD = { lat: 0.4, lon: 0.5 };
const MAX_TILES_PER_AGENCY = 100;

export function lonLatToTile(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom;
  const latRad = (lat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return {
    x: Math.min(Math.max(x, 0), n - 1),
    y: Math.min(Math.max(y, 0), n - 1),
  };
}

/** CIV-5044: the tile range an [s, w, n, e] box spans at a zoom (shared with build-pmtiles-incremental). */
export function tileRangeForBbox([s, w, n, e]: readonly [number, number, number, number], zoom: number): { xMin: number; xMax: number; yMin: number; yMax: number; width: number; height: number } {
  const topLeft = lonLatToTile(w, n, zoom);
  const bottomRight = lonLatToTile(e, s, zoom);
  const xMin = Math.min(topLeft.x, bottomRight.x);
  const xMax = Math.max(topLeft.x, bottomRight.x);
  const yMin = Math.min(topLeft.y, bottomRight.y);
  const yMax = Math.max(topLeft.y, bottomRight.y);
  return { xMin, xMax, yMin, yMax, width: xMax - xMin + 1, height: yMax - yMin + 1 };
}

/**
 * Every tile spanned by an agency's bbox at the sampling zoom, up to the cap.
 * The center tile is always included so small agencies cannot disappear from
 * the check when a large fallback area is sampled with a sparse grid.
 */
export function tilesForAgency(agency: CoverageAgency, zoom: number, maxTiles = MAX_TILES_PER_AGENCY): Array<{ x: number; y: number }> {
  const [centerLat, centerLon] = agency.center;
  const { xMin, xMax, yMin, yMax, width, height } = tileRangeForBbox(agency.bbox ?? [
    centerLat - FALLBACK_PAD.lat,
    centerLon - FALLBACK_PAD.lon,
    centerLat + FALLBACK_PAD.lat,
    centerLon + FALLBACK_PAD.lon,
  ], zoom);
  const centerTile = lonLatToTile(centerLon, centerLat, zoom);
  const tiles: Array<{ x: number; y: number }> = [];
  const addTile = (tile: { x: number; y: number }) => {
    if (!tiles.some(existing => existing.x === tile.x && existing.y === tile.y)) tiles.push(tile);
  };

  if (width * height <= maxTiles) {
    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) addTile({ x, y });
    }
  } else {
    const gridDim = Math.max(1, Math.floor(Math.sqrt(maxTiles)));
    for (let i = 0; i < gridDim; i++) {
      for (let j = 0; j < gridDim; j++) {
        addTile({
          x: xMin + Math.round((i / Math.max(1, gridDim - 1)) * (width - 1)),
          y: yMin + Math.round((j / Math.max(1, gridDim - 1)) * (height - 1)),
        });
      }
    }
  }
  addTile(centerTile);
  return tiles;
}

type RouteArtifact = {
  resumingRoutes?: Record<string, string> | null;
  features?: Array<{
    geometry?: { type?: string } | null;
    properties?: Record<string, unknown> | null;
  }>;
} | null | undefined;

/**
 * Whether a published route artifact is schedule-only: it has route features, but none of them is
 * a line. Feeds without usable shapes publish their routes as Points (noRouteShape), and PMTiles
 * keep lines only, so such an agency legitimately has zero route features in the archive. It must
 * not fail the coverage gate (that would block every release); an agency that does have lines and
 * is still missing from the archive is a real gap and keeps failing.
 */
export function isScheduleOnlyRouteArtifact(artifact: RouteArtifact): boolean {
  const routes = (artifact?.features ?? []).filter(f => f?.properties?.routeId != null && f.properties.stopId == null);
  if (routes.length === 0) return false;
  return routes.every(f => f.geometry?.type !== 'LineString' && f.geometry?.type !== 'MultiLineString');
}

/**
 * Whether a published route artifact is a recognised seasonal pause (CIV-1082, the CIV-1076 signal): no
 * route lines this week, every route in the feed runs again later in the same feed (`resumingRoutes`), and
 * the feed has not expired. Telluride and Mountain Village between seasons publish exactly this, so the
 * tiles have nothing of theirs to find. An empty artifact without `resumingRoutes` (a broken or partial
 * feed), one with any line still drawn, or an expired feed keeps failing the gate.
 */
export function isSeasonalPauseRouteArtifact(artifact: RouteArtifact, lastFeedExpiry: string | null | undefined, todayYmd: string): boolean {
  if (!artifact || Object.keys(artifact.resumingRoutes ?? {}).length === 0) return false;
  if (lastFeedExpiry && /^\d{8}$/.test(lastFeedExpiry) && lastFeedExpiry < todayYmd) return false;
  return !(artifact.features ?? []).some(f => f?.properties?.routeId != null && f.properties.stopId == null
    && (f.geometry?.type === 'LineString' || f.geometry?.type === 'MultiLineString'));
}

export interface TileInclusionAgency extends ShowsEntry {
  pmtilesPending?: boolean;
  lastFeedExpiry?: string | null;
  lastRefreshedAt?: string | null;
}

/**
 * Whether build-pmtiles puts this agency into the tiles. Hidden, staged and
 * pending agencies stay out (their R2 artifacts may still be updated), so the
 * coverage gate must expect them to be missing. One predicate for the build,
 * the coverage gate and the release smoke sample keeps the three in step.
 */
export function isBuiltIntoTiles(agency: TileInclusionAgency): boolean {
  return !agency.pmtilesPending
    && agencyShowsPublicly(agency)
    && (!!agency.lastFeedExpiry || !!agency.lastRefreshedAt);
}

/** An agency the coverage gate fails on when it has no route features in the archive. */
export function mustAppearInTiles(agency: TileInclusionAgency): boolean {
  return isBuiltIntoTiles(agency) && !!agency.lastFeedExpiry;
}

/** CIV-7853: the map build's line on the agencies it leaves out. Its log is public, so a hidden one is only counted. */
export function notInTilesLine(agencies: ReadonlyArray<TileInclusionAgency & { slug: string }>): string {
  const shown = new Set(agencies.filter(a => agencyShowsPublicly(a)).map(a => a.slug));
  return `Left out of the map files, as they aren't on the public site or have no published refresh: ${publicNames(agencies.map(a => a.slug).sort(), shown)}.`;
}

/** CIV-7853: a list in the coverage check's log, the same way. */
export const agencyLines = (agencies: ReadonlyArray<TileInclusionAgency & { slug: string; name: string }>): string[] =>
  publicLines(agencies, a => agencyShowsPublicly(a), a => `- ${a.slug} (${a.name})`).map(line => `  ${line}`);
