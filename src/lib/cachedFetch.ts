import { idbGet, idbSet } from './idbCache.js';
import { withVersionParam } from './versionedUrl.js';

/** How long a file may take to arrive before the read gives up. */
export const FETCH_TIMEOUT_MS = 60_000;

/**
 * A file's JSON from this browser's stored copy, else the network (stored once read, after `transform` has changed it in
 * place, so the stored copy is the changed one); the status when the file isn't there. A stored copy is returned as it is.
 * `onDownload` is called when the network read starts, never for a stored copy.
 */
export async function readCachedOrFetch<T>(
  url: string,
  idbKey: string,
  weekVer: string,
  transform?: (data: T) => void,
  onDownload?: () => void,
): Promise<{ data: T } | { status: number }> {
  const cached = await idbGet<T>(idbKey);
  if (cached) return { data: cached };
  onDownload?.();
  const r = await fetch(withVersionParam(url, weekVer), { cache: 'default', signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : undefined });
  if (!r.ok) return { status: r.status };
  const data = await r.json() as T;
  transform?.(data);
  await idbSet(idbKey, data);
  return { data };
}
