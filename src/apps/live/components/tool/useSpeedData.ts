import { useEffect, useState } from 'react';
import type { SpeedFile } from '../../../../../shared/liveSpeed';
import { liveCloudFetch } from '../../../../lib/liveCloudFetch';

// One fetch per route and agency, kept for the page's life (the files change only when Studio's Live run rebuilds them).
const cache = new Map<string, Promise<SpeedFile | null>>();

/** CIV-4074: Speed files are Studio's: the public cloud reader answers 404, and a dev build asks the local API (liveCloudFetch). */
function load(agency: string, route: string): Promise<SpeedFile | null> {
  const key = `${agency}::${route}`;
  let p = cache.get(key);
  if (!p) {
    p = liveCloudFetch('speed', { agency, route })
      .then(r => (r.ok ? r.json() as Promise<{ status: string; file?: SpeedFile }> : null))
      .then(j => (j?.status === 'ready' && j.file && Array.isArray(j.file.stretches) ? j.file : null))
      .catch(() => null);
    cache.set(key, p);
    p.then(d => { if (!d) cache.delete(key); });
  }
  return p;
}

/** One empty map for every render with nothing loaded (a fresh one each render would loop the map's model, as in useTimeLossData). */
const NONE: Map<string, SpeedFile> = new Map();

/** CIV-4074: every listed route's Speed file, for Studio's Speed map. Only while `enabled`; routes without one are left out. */
export function useSpeedData(agency: string, routes: readonly string[], enabled: boolean): Map<string, SpeedFile> {
  const [data, setData] = useState<{ key: string; map: Map<string, SpeedFile> }>({ key: '', map: new Map() });
  const key = `${agency}|${routes.join(',')}`;
  useEffect(() => {
    if (!enabled || !agency || !routes.length) return;
    let cancelled = false;
    Promise.all(routes.map(r => load(agency, r).then(d => [r, d] as const))).then(pairs => {
      if (!cancelled) setData({ key, map: new Map(pairs.filter((p): p is readonly [string, SpeedFile] => !!p[1])) });
    });
    return () => { cancelled = true; };
  }, [enabled, agency, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return enabled && data.key === key ? data.map : NONE;
}
