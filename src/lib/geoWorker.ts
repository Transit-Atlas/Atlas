import { idbGet, idbSet } from './idbCache.js';
import { withVersionParam } from './versionedUrl.js';
import { normalizeRouteFilterFeatures } from '../../shared/routeHeadwayFilter';
import { joinAgencyDays } from '../../shared/agencyDayFiles';

/**
 * CIV-4935: route GeoJSON gets its route-level safeguards here, off the main thread (on a throttled phone this took
 * about 1 s of the home page's 2.6 s agency-data task). The stored copy stays as published; every copy sent is
 * normalized, and agencyGeo.ts skips its own pass for anything marked `normalized`.
 */
function send(slug: string, type: string, data: GeoJSON.FeatureCollection, key?: string): void {
  if (type !== 'corridors') normalizeRouteFilterFeatures(data.features as Parameters<typeof normalizeRouteFilterFeatures>[0]);
  const normalized = type !== 'corridors';
  // Sent in parts so the main thread reads a big agency (TTC's 3 MB) as several short tasks, not one long one.
  const all = data.features;
  const parts = Math.max(1, Math.ceil(all.length / FEATURES_PER_MESSAGE));
  for (let part = 0; part < parts; part++) {
    const features = all.slice(part * FEATURES_PER_MESSAGE, (part + 1) * FEATURES_PER_MESSAGE);
    self.postMessage(part === 0
      ? { slug, key, type, success: true, data: { ...data, features }, normalized, part, parts }
      : { slug, key, type, success: true, features, part, parts });
  }
}

/** Features per message: small enough that reading one part stays a short task on a slow phone. */
const FEATURES_PER_MESSAGE = 150;

/** A file's JSON, from this browser's stored copy or the network; null with the status when it isn't there. */
async function readFile(url: string, idbKey: string, weekVer: string): Promise<{ data: GeoJSON.FeatureCollection } | { status: number }> {
  const cached = await idbGet<GeoJSON.FeatureCollection>(idbKey);
  if (cached) return { data: cached };
  const r = await fetch(withVersionParam(url, weekVer), { cache: 'default', signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(60_000) : undefined });
  if (!r.ok) return { status: r.status };
  const data = await r.json() as GeoJSON.FeatureCollection;
  await idbSet(idbKey, data);
  return { data };
}

/**
 * CIV-5061: an agency's day files. `parts` are [url, name] pairs; with a shared file first ('shared') the answer is the
 * shared file joined with the day files, else the day files' routes alone (the other days, read after the first view).
 */
async function readDays(e: MessageEvent): Promise<void> {
  const { slug, key, name, weekVer, parts } = e.data as { slug: string; key: string; name: string; weekVer: string; parts: Array<[string, string]> };
  const files: GeoJSON.FeatureCollection[] = [];
  for (const [url, part] of parts) {
    const got = await readFile(url, `${slug}-day-${part}-${weekVer}`, weekVer);
    if ('status' in got) {
      self.postMessage({ slug, key, type: 'geo', success: false, error: `HTTP ${got.status}`, status: got.status });
      return;
    }
    files.push(got.data);
  }
  const withShared = parts[0]?.[1] === 'shared';
  const data = withShared
    ? joinAgencyDays(files[0] as never, files.slice(1) as never) as unknown as GeoJSON.FeatureCollection
    : { type: 'FeatureCollection' as const, features: files.flatMap(f => f.features) };
  for (const f of data.features) {
    const p = f.properties as Record<string, unknown> | null;
    if (p) p.agencyName = name;
  }
  send(slug, 'geo', data, key);
}

self.addEventListener('message', async (e: MessageEvent) => {
  const { type, slug, url, name, weekVer } = e.data;

  try {
    if (type === 'geo-days') { await readDays(e); return; }
    const idbKey = type === 'corridors' ? `${slug}-corridors-${weekVer}` : `${slug}-${weekVer}`;
    const cached = await idbGet<GeoJSON.FeatureCollection>(idbKey);

    if (cached) {
      send(slug, type, cached);
      return;
    }

    const r = await fetch(withVersionParam(url, weekVer), { cache: 'default', signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(60_000) : undefined });
    if (!r.ok) {
      // The status goes back with the error so a missing file (404) can be told apart from a failed load (#1899).
      self.postMessage({ slug, type, success: false, error: `HTTP ${r.status}`, status: r.status });
      return;
    }

    const data = await r.json() as GeoJSON.FeatureCollection;

    for (const f of data.features) {
      const p = f.properties as Record<string, unknown> | null;
      if (p) {
        if (type === 'corridors') {
          p.agencySlug = slug;
        } else {
          p.agencyName = name;
        }
      }
    }

    await idbSet(idbKey, data);
    send(slug, type, data);
  } catch (err: any) {
    self.postMessage({ slug, key: e.data.key, type: type === 'geo-days' ? 'geo' : type, success: false, error: err.message || String(err) });
  }
});
