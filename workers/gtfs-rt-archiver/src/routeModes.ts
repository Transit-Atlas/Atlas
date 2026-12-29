import { boundText, type BoundStored } from '../../../shared/storedText';
import { STUDIO_FILES_PREFIX } from '../../../shared/studioFiles';
import { studioVehiclesFileName, type StudioVehiclesFile } from '../../../shared/studioVehicles';

/**
 * CIV-4421: an agency's route_id-to-mode map for the recorder's per-mode count (Studio Fleet's one row per mode), from its
 * Studio vehicles file in the private Live bucket (STUDIO_BUCKET, atlas-mcp-live), which the cloud rebuild writes from the
 * feed's own routes (pipeline/studioVehiclesFile.ts routeModes): never typed by hand, and current with each rebuild.
 * Kept per isolate for ROUTE_MODES_TTL_MS, so a busy minute reads nothing; an agency with no file, a file from before
 * routeModes, or a failed read gives no map, and its snapshot carries no per-mode count (Fleet keeps the whole-network row).
 */
export const ROUTE_MODES_TTL_MS = 60 * 60 * 1000;

type Getter = { get(key: string): Promise<BoundStored | null> };
const cache = new Map<string, { at: number; modeOf: ((routeId: string) => number | undefined) | undefined }>();

export async function routeModeOf(bucket: Getter | undefined, slug: string, now = Date.now()): Promise<((routeId: string) => number | undefined) | undefined> {
  if (!bucket) return undefined;
  const hit = cache.get(slug);
  if (hit && now - hit.at < ROUTE_MODES_TTL_MS) return hit.modeOf;
  let modeOf: ((routeId: string) => number | undefined) | undefined;
  try {
    const obj = await bucket.get(`${STUDIO_FILES_PREFIX}${studioVehiclesFileName(slug)}`);
    const modes = obj ? (JSON.parse(await boundText(obj)) as StudioVehiclesFile).routeModes : undefined;
    if (modes && typeof modes === 'object') modeOf = routeId => modes[routeId];
  } catch {
    modeOf = undefined;
  }
  cache.set(slug, { at: now, modeOf });
  return modeOf;
}

/** Tests only: forget every agency's map. */
export const clearRouteModes = () => cache.clear();
