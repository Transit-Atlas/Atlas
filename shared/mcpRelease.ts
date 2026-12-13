/**
 * Which published release the Atlas Studio MCP reads (CIV-1855, CIV-2014): the release pointer the map reads
 * (`<origin>/atlas/release.json`), counted only once that release's MCP files are up (`mcp/manifest.json`), since the
 * pointer can move before they are uploaded. One place for the hosted Worker and the local server.
 */
import { isCompatibleReleasePointer, type ReleasePointerFields } from './artifactSchema';
import { parseReleaseHistory, RELEASE_HISTORY_KEY } from './releaseHistory';
import { releaseMcpPrefix, releasePrefixOf } from './rules/paths';

import { MCP_SERVER_TITLE } from './pageNames';
/** Where a release's MCP files sit under the data origin. */
export const mcpReleaseBase = (origin: string, releaseId: string): string => `${origin.replace(/\/$/, '')}/${releaseMcpPrefix(releaseId)}`;

export type McpReleaseCheck =
  | { kind: 'ready'; releaseId: string; base: string; /** CIV-4852: when the manifest was built; the daily rebuild rewrites a live release's files, so a new stamp means new files. */ builtAt?: string;
      /** CIV-4939: set when the pointer's release has no MCP files yet and this is the newest earlier release that has them. */ fallbackFrom?: string }
  /** The pointer names a release whose MCP files aren't up yet. */
  | { kind: 'notReady'; releaseId: string }
  /** The pointer names a release this code can't read (another artifact schema or tile rules), which the map refuses too (CIV-3019). */
  | { kind: 'incompatible'; releaseId: string };

/**
 * Reads the pointer, then checks the release's manifest. Throws when the pointer can't be read. `get` reads a URL under
 * the origin: fetch by default; the hosted Worker passes one over its R2 binding (CIV-3165).
 */
export async function checkMcpRelease(origin: string, init?: RequestInit, get: typeof fetch = fetch): Promise<McpReleaseCheck> {
  const res = await get(`${origin.replace(/\/$/, '')}/atlas/release.json`, init);
  if (!res.ok) throw new Error(`The release pointer could not be read (${res.status}).`);
  const pointer = (await res.json()) as ReleasePointerFields & { releaseId: string };
  const { releaseId } = pointer;
  if (!isCompatibleReleasePointer(pointer)) return { kind: 'incompatible', releaseId: String(releaseId) };
  const own = await readyRelease(origin, releaseId, init, get);
  if (own) return own;
  // CIV-4939 (#1524): a server with nothing loaded yet (a fresh Worker) answered "no schedule files" while the pointer's
  // release had none up. It answers from the newest earlier release that has them and this code can read, until they are.
  const fallback = await earlierReadyRelease(origin, releaseId, init, get);
  return fallback ? { ...fallback, fallbackFrom: releaseId } : { kind: 'notReady', releaseId };
}

/** How many earlier releases (newest first) the fallback tries before giving up. */
export const MCP_FALLBACK_TRIES = 3;

async function readyRelease(origin: string, releaseId: string, init: RequestInit | undefined, get: typeof fetch): Promise<Extract<McpReleaseCheck, { kind: 'ready' }> | null> {
  const base = mcpReleaseBase(origin, releaseId);
  const ready = await get(`${base}/manifest.json`, init);
  if (!ready.ok) return null;
  const builtAt = ((await ready.json().catch(() => null)) as { builtAt?: unknown } | null)?.builtAt;
  return { kind: 'ready', releaseId, base, ...(typeof builtAt === 'string' ? { builtAt } : {}) };
}

async function earlierReadyRelease(origin: string, current: string, init: RequestInit | undefined, get: typeof fetch): Promise<Extract<McpReleaseCheck, { kind: 'ready' }> | null> {
  const root = origin.replace(/\/$/, '');
  const history = await get(`${root}/${RELEASE_HISTORY_KEY}`, init).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const earlier = parseReleaseHistory(history).map(e => e.releaseId).filter(id => id !== current).reverse().slice(0, MCP_FALLBACK_TRIES);
  for (const id of earlier) {
    const manifest = await get(`${root}/${releasePrefixOf({ releaseId: id })}/manifest.json`, init).then(r => (r.ok ? r.json() : null)).catch(() => null);
    if (!manifest || !isCompatibleReleasePointer(manifest as ReleasePointerFields)) continue;
    const ready = await readyRelease(origin, id, init, get);
    if (ready) return ready;
  }
  return null;
}

/**
 * What the MCP says when it has no release to answer from (#2163, CIV-3988): files not up yet, or a release this code
 * can't read (published before the code that reads it was deployed), so the second no longer reads as missing files.
 */
export function noReleaseMessage(check: Exclude<McpReleaseCheck, { kind: 'ready' }>): string {
  return check.kind === 'incompatible'
    ? `${MCP_SERVER_TITLE} can’t read the current release yet: it was published for newer code than this server runs. Try again later.`
    : `${MCP_SERVER_TITLE} has no schedule files for the current release yet. Try again later.`;
}
