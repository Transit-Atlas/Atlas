import { boundText } from '../../../shared/storedText';
import { STUDIO_FILES_PREFIX } from '../../../shared/studioFiles';
import { studioVehiclesFileName, type StudioVehiclesFile } from '../../../shared/studioVehicles';

/**
 * CIV-4421: an agency's route_id-to-mode map for the recorder's per-mode count (Studio Fleet's one row per mode), from its
 * Studio vehicles file in the private Live bucket (STUDIO_BUCKET, atlas-mcp-live), which the cloud rebuild writes from the
 * feed's own routes (pipeline/studioVehiclesFile.ts routeModes): never typed by hand, and current with each rebuild.
 * Kept per isolate for ROUTE_MODES_TTL_MS, so a busy minute reads nothing; an agency with no file, a file from before
 * routeModes, or a failed read gives no map, and its snapshot carries no per-mode count (Fleet keeps the whole-network row).
 *
 * CIV-7942: Cloudflare starts a new isolate many times an hour, and each read every agency's file again (about 11,000 billed reads a
 * day). So once an hour one run joins them in ROUTE_MODES_KEY, and a new isolate reads that. Without a recent one, or for an agency it
 * leaves out, the agency's own file is read as before.
 */
export const ROUTE_MODES_TTL_MS = 60 * 60 * 1000;
export const ROUTE_MODES_KEY = 'recorder/route-modes.json';
/** The minute of each hour the files are joined: well clear of the packing runs. */
export const JOIN_MODES_MINUTE = 45;
/** A joined file older than this missed its hourly run, so it isn't used. */
const JOINED_KEPT_MS = 2 * ROUTE_MODES_TTL_MS;

/** Every agency waits on this one read, so one that hangs must not cost them all their snapshot. */
export const JOINED_WAIT_MS = 3000;

type Modes = Record<string, number>;
/** `null`: the agency has no map. An agency whose file couldn't be read isn't in it. */
interface JoinedModes { at: number; agencies: Record<string, Modes | null> }
interface ModesEnv { BUCKET: R2Bucket; STUDIO_BUCKET?: R2Bucket }
const cache = new Map<string, { at: number; modeOf: ((routeId: string) => number | undefined) | undefined }>();
/** One read of the joined file a run, by the run's own env: a run must never wait on a read another run started. */
const joinedOfRun = new WeakMap<object, Promise<JoinedModes | null>>();

async function ownModes(bucket: R2Bucket, slug: string): Promise<Modes | null> {
  const obj = await bucket.get(`${STUDIO_FILES_PREFIX}${studioVehiclesFileName(slug)}`);
  const modes = obj ? (JSON.parse(await boundText(obj)) as StudioVehiclesFile).routeModes : undefined;
  return modes && typeof modes === 'object' ? modes : null;
}

async function readJoinedModes(bucket: R2Bucket, now: number): Promise<JoinedModes | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooSlow = new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), JOINED_WAIT_MS); });
  const read = (async () => {
    const obj = await bucket.get(ROUTE_MODES_KEY);
    const joined = obj ? JSON.parse(await boundText(obj)) as Partial<JoinedModes> : null;
    return joined?.agencies && typeof joined.at === 'number' && now - joined.at < JOINED_KEPT_MS ? joined as JoinedModes : null;
  })().catch(() => null);
  try { return await Promise.race([read, tooSlow]); } finally { clearTimeout(timer); }
}

export async function routeModeOf(env: ModesEnv, slug: string, now = Date.now()): Promise<((routeId: string) => number | undefined) | undefined> {
  if (!env.STUDIO_BUCKET) return undefined;
  const hit = cache.get(slug);
  if (hit && now - hit.at < ROUTE_MODES_TTL_MS) return hit.modeOf;
  let joined = joinedOfRun.get(env);
  if (!joined) joinedOfRun.set(env, joined = readJoinedModes(env.BUCKET, now));
  const agencies = (await joined)?.agencies;
  const modes = agencies && Object.hasOwn(agencies, slug) ? agencies[slug] : await ownModes(env.STUDIO_BUCKET, slug).catch(() => null);
  const modeOf = modes ? (routeId: string): number | undefined => modes[routeId] : undefined;
  cache.set(slug, { at: now, modeOf });
  return modeOf;
}

/** Once an hour: every agency's map in one file. An agency whose file can't be read is left out, and nothing is written if none could be. */
export async function joinModesRun(feeds: readonly { slug: string }[], env: ModesEnv, runStartMs: number): Promise<PromiseSettledResult<string>[]> {
  const studio = env.STUDIO_BUCKET;
  if (!studio || new Date(runStartMs).getUTCMinutes() !== JOIN_MODES_MINUTE) return [];
  return Promise.allSettled([(async () => {
    const read = await Promise.allSettled(feeds.map(async f => [f.slug, await ownModes(studio, f.slug)] as const));
    const agencies = Object.fromEntries(read.flatMap(r => (r.status === 'fulfilled' ? [r.value] : [])));
    const count = Object.keys(agencies).length;
    if (!count) throw new Error(`${ROUTE_MODES_KEY}: no agency's file could be read, so it was not written`);
    await env.BUCKET.put(ROUTE_MODES_KEY, JSON.stringify({ at: runStartMs, agencies } satisfies JoinedModes), { httpMetadata: { contentType: 'application/json' } });
    return `${ROUTE_MODES_KEY}: ${count} of ${feeds.length} agencies`;
  })()]);
}

/** Tests only: forget every agency's map. */
export const clearRouteModes = () => cache.clear();
