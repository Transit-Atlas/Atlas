import { idbGet, idbSet } from './idbCache.js';
import { withVersionParam } from './versionedUrl.js';
import { normalizeRouteFilterFeatures } from '../../shared/routeHeadwayFilter';

/**
 * CIV-4935: route GeoJSON gets its route-level safeguards here, off the main thread (on a throttled phone this took
 * about 1 s of the home page's 2.6 s agency-data task). The stored copy stays as published; every copy sent is
 * normalized, and agencyGeo.ts skips its own pass for anything marked `normalized`.
 */
function send(slug: string, type: string, data: GeoJSON.FeatureCollection): void {
  if (type !== 'corridors') normalizeRouteFilterFeatures(data.features as Parameters<typeof normalizeRouteFilterFeatures>[0]);
  const normalized = type !== 'corridors';
  // Sent in parts so the main thread reads a big agency (TTC's 3 MB) as several short tasks, not one long one.
  const all = data.features;
  const parts = Math.max(1, Math.ceil(all.length / FEATURES_PER_MESSAGE));
  for (let part = 0; part < parts; part++) {
    const features = all.slice(part * FEATURES_PER_MESSAGE, (part + 1) * FEATURES_PER_MESSAGE);
    self.postMessage(part === 0
      ? { slug, type, success: true, data: { ...data, features }, normalized, part, parts }
      : { slug, type, success: true, features, part, parts });
  }
}

/** Features per message: small enough that reading one part stays a short task on a slow phone. */
const FEATURES_PER_MESSAGE = 150;

self.addEventListener('message', async (e: MessageEvent) => {
  const { type, slug, url, name, weekVer } = e.data;

  try {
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
    self.postMessage({ slug, type, success: false, error: err.message || String(err) });
  }
});
