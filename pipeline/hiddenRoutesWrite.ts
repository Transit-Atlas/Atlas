/**
 * CIV-5210: the one write of atlas/hidden-routes.json, shared by refresh.ts and process-gtfs.ts. It merges the given
 * agencies' hidden routes into the file in R2, keeps only agencies that show publicly, and logs a failed write as a
 * warning (the refresh goes on without it).
 */
import { r2Get, r2Put } from './r2.js';
import { mergeHiddenRoutes, type HiddenRouteRecord, type HiddenRoutesFile } from './hiddenRoutes.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';

import { HIDDEN_ROUTES_KEY } from '../shared/rules/paths.js';
export { HIDDEN_ROUTES_KEY };

export interface HiddenRoutesIo {
  get: (key: string) => Promise<string | null>;
  put: (key: string, body: string) => Promise<unknown>;
}

export async function writeHiddenRoutes(
  updates: Array<{ agencySlug: string; routes: HiddenRouteRecord[] }>,
  agencies: ReadonlyArray<ShowsEntry & { slug: string }>,
  io: HiddenRoutesIo = { get: r2Get, put: r2Put },
): Promise<void> {
  try {
    let existing: HiddenRoutesFile | null = null;
    const raw = await io.get(HIDDEN_ROUTES_KEY);
    if (raw) existing = JSON.parse(raw) as HiddenRoutesFile;
    const hiddenRoutes = mergeHiddenRoutes(existing, updates, new Set(agencies.filter(a => agencyShowsPublicly(a)).map(a => a.slug)));
    await io.put(HIDDEN_ROUTES_KEY, JSON.stringify(hiddenRoutes));
    console.log(`  hidden-routes.json → R2 (${hiddenRoutes.routeCount} routes)`);
  } catch (e) {
    console.warn(`  [warn] hidden-routes.json write failed — ${e instanceof Error ? e.message : e}`);
  }
}
