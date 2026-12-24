import { useEffect, useState } from 'react';
import { liveCloudNetworkByHourUrl } from '../../../shared/liveCloud';
import type { NetworkByHourBody } from '../../../shared/liveNetworkByHour';

/**
 * CIV-3763: the agency's whole-network counts each hour of its last complete service day of today's day type, from the
 * cloud recorder (atlas-live-read /live/network-count-by-hour), for Fleet's chart when a row is hovered. Read once per
 * agency and service day (`serviceDate`, so a page left open overnight takes the new day's; CIV-6205); null when the agency isn't recorded or has no counts, so the chart keeps the schedule.
 */
export function useNetworkByHour(slug: string, enabled: boolean, serviceDate: string | null): NetworkByHourBody | null {
  const [body, setBody] = useState<NetworkByHourBody | null>(null);
  useEffect(() => {
    setBody(null);
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(liveCloudNetworkByHourUrl(slug));
        const json = res.ok ? (await res.json()) as NetworkByHourBody : null;
        if (!cancelled) setBody(json?.hours && Object.keys(json.hours).length ? json : null);
      } catch {
        if (!cancelled) setBody(null);
      }
    })();
    return () => { cancelled = true; };
  }, [slug, enabled, serviceDate]);
  return body;
}
