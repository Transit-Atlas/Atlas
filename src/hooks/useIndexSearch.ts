import { useEffect, useMemo, useRef, useState } from 'react';
import type { ViewportBounds } from './useIntervalStats';
import { queryRouteKeys, type SearchRoutesFile, type SearchStopsFile } from '../../shared/searchIndex';
import { localDateIn } from '../../shared/onDemandAvailability';
import { loadSearchRoutes, loadSearchStops } from '../lib/searchIndex';
import { searchIndexRouteResults, searchIndexStopResults, type RouteSearchResult, type StopSearchResult } from '../utils/searchResults';

/** How long a new search rests on one letter before that letter's routes, a bigger file, are fetched; typing on skips them. */
const ONE_LETTER_WAIT_MS = 300;

/**
 * Route and stop matches from the every-agency search index (CIV-1048), limited to the agencies
 * the app lists. `pending` is true while the files for the current query are still loading.
 */
export function useIndexSearch(
  query: string,
  bounds: ViewportBounds | null,
  agencyNames: ReadonlyMap<string, string>,
  /** Each agency's time zone: a stopped route's row goes on the day it's back there (CIV-6292). */
  timezones?: ReadonlyMap<string, string | null | undefined>,
): { routes: RouteSearchResult[]; stops: StopSearchResult[]; pending: boolean } {
  const q = query.trim();
  const [loaded, setLoaded] = useState<{ query: string; keys: string; file: SearchRoutesFile | null } | null>(null);
  const [stops, setStops] = useState<{ query: string; file: SearchStopsFile | null } | null>(null);

  // One letter matches too much to be worth its routes; they load from the second. Deleted back to one letter, the list stays.
  const wantsRoutes = q.length >= 2 || (q !== '' && loaded !== null);
  // Which routes the query reads: the same for "50" and "504", so typing on downloads nothing more (CIV-6264).
  const keys = useMemo(() => queryRouteKeys(q).join('\n'), [q]);
  useEffect(() => {
    if (!wantsRoutes || loaded?.keys === keys) return;
    let live = true;
    const load = () => { void loadSearchRoutes(q).then(file => { if (live) setLoaded({ query: q, keys, file }); }); };
    const wait = q.length === 1 && !loaded?.query.startsWith(q) ? setTimeout(load, ONE_LETTER_WAIT_MS) : undefined;
    if (wait === undefined) load();
    return () => { live = false; clearTimeout(wait); };
  }, [q, keys, wantsRoutes, loaded]);
  // Deleting: the routes already listed that still match stay until the shorter search's own arrive.
  const routesFile = wantsRoutes && (loaded?.keys === keys || loaded?.query.startsWith(q)) ? loaded.file : null;

  // Deleting down to two letters: one letter's routes are a bigger file, so it starts coming before it is asked for.
  const before = useRef('');
  useEffect(() => {
    if (q.length === 2 && before.current.length > 2 && before.current.startsWith(q)) void loadSearchRoutes(q.slice(0, 1));
    before.current = q;
  }, [q]);

  useEffect(() => {
    if (!q) return;
    let live = true;
    loadSearchStops(q).then(file => { if (live) setStops({ query: q, file }); });
    return () => { live = false; };
  }, [q]);

  const nameOf = useMemo(() => (slug: string) => agencyNames.get(slug) ?? null, [agencyNames]);
  const todayOf = useMemo(() => (slug: string) => localDateIn(timezones?.get(slug)), [timezones]);
  const routes = useMemo(
    () => (q && routesFile ? searchIndexRouteResults(routesFile, q, bounds, nameOf, todayOf) : []),
    [q, routesFile, bounds, nameOf, todayOf],
  );
  const stopFile = stops?.query === q ? stops.file : null;
  const stopResults = useMemo(
    () => (q && stopFile ? searchIndexStopResults(stopFile, q, bounds, nameOf) : []),
    [q, stopFile, bounds, nameOf],
  );
  const pending = !!q && ((wantsRoutes && loaded?.keys !== keys) || stops?.query !== q);
  return { routes, stops: stopResults, pending };
}
