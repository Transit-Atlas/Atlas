import { useEffect, useState } from 'react';
import { liveCloudFetch } from '../lib/liveCloudFetch';
import { LIVE_TRIPS_TODAY_REUSE_SEC } from '../../shared/rules/live';

/** A route's trips made today by clock hour, and the hours reached so far with too few recordings to count. */
export interface LiveTripsToday { trips: Record<number, number>; notRecorded: number[] }

/** CIV-5473: the open Live route's trips made today, read again every minute; null while loading, with none recorded or on a failure. */
export function useLiveTripsToday(agency: string | null, route: string | null): LiveTripsToday | null {
  const key = agency && route ? `${agency}::${route}` : null;
  const [read, setRead] = useState<{ key: string; day: LiveTripsToday | null } | null>(null);
  useEffect(() => {
    if (!agency || !route || !key) return;
    let live = true;
    const load = () => liveCloudFetch('trips-today', { agency, route })
      .then(r => (r.ok ? r.json() as Promise<Partial<LiveTripsToday>> : null))
      .then(d => { if (live) setRead({ key, day: d?.trips ? { trips: d.trips, notRecorded: d.notRecorded ?? [] } : null }); })
      // A failed refresh keeps the last count; it is today's, only older.
      .catch(() => { if (live) setRead(prev => (prev?.key === key ? prev : { key, day: null })); });
    void load();
    const timer = setInterval(load, LIVE_TRIPS_TODAY_REUSE_SEC * 1000);
    return () => { live = false; clearInterval(timer); };
  }, [agency, route, key]);
  return read && read.key === key ? read.day : null;
}
