import { useEffect, useState } from 'react';

/**
 * CIV-5576: a hook reading one file per listed route of an agency (Speed files, the time-loss report's stop pairs). Each
 * hook it makes keeps its own page-life cache, one fetch per agency and route, dropping a miss so a later read tries again,
 * and one empty map for every render with nothing loaded (a fresh one each render looped the map's model). Only while
 * `enabled`; routes without a file are left out.
 */
export function routeFilesHook<T>(fetchOne: (agency: string, route: string) => Promise<T | null>) {
  const cache = new Map<string, Promise<T | null>>();
  const load = (agency: string, route: string): Promise<T | null> => {
    const key = `${agency}::${route}`;
    let p = cache.get(key);
    if (!p) {
      p = fetchOne(agency, route).catch(() => null);
      cache.set(key, p);
      p.then(d => { if (!d) cache.delete(key); });
    }
    return p;
  };
  const NONE: Map<string, T> = new Map();
  return function useRouteFiles(agency: string, routes: readonly string[], enabled: boolean): Map<string, T> {
    const [data, setData] = useState<{ key: string; map: Map<string, T> }>({ key: '', map: new Map() });
    const key = `${agency}|${routes.join(',')}`;
    useEffect(() => {
      if (!enabled || !agency || !routes.length) return;
      let cancelled = false;
      Promise.all(routes.map(r => load(agency, r).then(d => [r, d] as const))).then(pairs => {
        if (!cancelled) setData({ key, map: new Map(pairs.filter((p): p is readonly [string, Awaited<T>] => !!p[1]) as Array<readonly [string, T]>) });
      });
      return () => { cancelled = true; };
    }, [enabled, agency, key]); // eslint-disable-line react-hooks/exhaustive-deps
    return enabled && data.key === key ? data.map : NONE;
  };
}
