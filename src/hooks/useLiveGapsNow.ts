import { useEffect, useState } from 'react';
import { liveCloudFetch } from '../lib/liveCloudFetch';
import type { NetworkGapsNow } from '../../shared/liveGapsNow';

/** How often the network's gaps are read again while shown: the reader's own cache time (30 s). */
const REFRESH_MS = 30_000;

/** One gaps-now read for an agency: its answer while it has routes, else null (loading, off, or no answer). */
function readGapsNow(agency: string): Promise<NetworkGapsNow | null> {
  return liveCloudFetch('gaps-now', { agency })
    .then(r => (r.ok ? r.json() as Promise<Partial<NetworkGapsNow>> : null))
    .then(d => (d?.routes && d.agency === agency ? d as NetworkGapsNow : null))
    .catch(() => null);
}

/**
 * CIV-5476 phase 2: every Live route's gaps between vehicles now, for Studio Live's network Frequency view, read again
 * every 30 s while `enabled`. Null while loading, when off, or when the reader has no answer (every line then draws as not
 * measured, never a guess).
 */
export function useLiveGapsNow(agency: string | null | undefined, enabled: boolean): NetworkGapsNow | null {
  const [data, setData] = useState<NetworkGapsNow | null>(null);
  useEffect(() => {
    setData(null);
    if (!agency || !enabled) return;
    let live = true;
    const read = () => { void readGapsNow(agency).then(d => { if (live) setData(d); }); };
    read();
    const timer = setInterval(read, REFRESH_MS);
    return () => { live = false; clearInterval(timer); };
  }, [agency, enabled]);
  return data;
}

/**
 * CIV-6089: gaps-now for several agencies at once, keyed by slug, read again every 30 s while `enabled`: main Live's
 * route list can span the agencies in view. An agency with no answer stays absent, so its rows keep their vehicle count.
 * CIV-6107: main Live's map lines read this same answer, so each agency's gaps are asked for once for the list and the map.
 */
export function useLiveGapsNowMany(agencies: readonly string[], enabled: boolean): Record<string, NetworkGapsNow> {
  const [data, setData] = useState<Record<string, NetworkGapsNow>>({});
  const key = agencies.join(',');
  useEffect(() => {
    setData({});
    if (!enabled || !key) return;
    let live = true;
    const slugs = key.split(',');
    const read = () => {
      for (const agency of slugs) void readGapsNow(agency).then(d => { if (live && d) setData(prev => ({ ...prev, [agency]: d })); });
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    return () => { live = false; clearInterval(timer); };
  }, [key, enabled]);
  return data;
}
