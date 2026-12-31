import type { Agency } from '../App';
import type { ViewportBounds } from './useIntervalStats';
import type { AgencyLayers } from './useAgencyData';
import { bboxIntersects } from '../../shared/onDemandData';
import { viewportCenter } from '../utils/agencySearch';
import { getAgencyBbox } from '../utils/agencyBbox';

/** Max non-corridor agency FeatureCollections held in React state at once. */
export const MAX_AGENCY_LAYERS_IN_REACT = 24;

/**
 * Drop farthest-from-viewport agency layers when over the React memory cap.
 * Always keeps `pinned` slugs (search / selection), and those in view up to the cap, so a search never drops the agency on screen.
 * Returns null when no prune is needed.
 */
export function pruneAgencyLayers(
  layers: AgencyLayers,
  agencies: Agency[],
  bounds: ViewportBounds,
  pinned: Set<string>,
  max: number = MAX_AGENCY_LAYERS_IN_REACT,
): { layers: AgencyLayers; dropped: string[] } | null {
  const agencyKeys = Object.keys(layers);
  if (agencyKeys.length <= max) return null;

  const bySlug = new Map(agencies.map(a => [a.slug, a]));
  const [centerLat, centerLon] = viewportCenter(bounds);

  const scored = agencyKeys.map(slug => {
    const agency = bySlug.get(slug);
    const mustKeep =
      pinned.has(slug) ||
      (agency ? bboxIntersects(getAgencyBbox(agency), bounds) : false);
    const dist = agency
      ? Math.hypot(agency.center[0] - centerLat, agency.center[1] - centerLon)
      : Infinity;
    return { slug, mustKeep, dist };
  });

  // Prefer dropping non-mustKeep farthest first
  scored.sort((a, b) => {
    if (a.mustKeep !== b.mustKeep) return a.mustKeep ? 1 : -1;
    return b.dist - a.dist; // farthest first among droppable
  });

  const dropCount = agencyKeys.length - max;
  const dropped: string[] = [];
  for (const row of scored) {
    if (dropped.length >= dropCount) break;
    if (row.mustKeep) continue;
    dropped.push(row.slug);
  }
  // Still over: agencies in view go, farthest first, only while they alone are over the cap. A search can hold 25 agencies from anywhere, one more than
  // the cap, and typing "King" in Toronto dropped the TTC itself, whose lines and count then came and went (CIV-7896, CIV-7909).
  const inView = scored.filter(r => r.mustKeep && !pinned.has(r.slug));
  dropped.push(...inView.slice(0, Math.max(0, inView.length - max)).map(r => r.slug));

  if (dropped.length === 0) return null;

  const dropSet = new Set(dropped);
  const next: AgencyLayers = {};
  for (const [key, fc] of Object.entries(layers)) {
    if (dropSet.has(key)) continue;
    next[key] = fc;
  }
  return { layers: next, dropped };
}
