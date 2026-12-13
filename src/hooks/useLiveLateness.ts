import { useEffect, useState } from 'react';
import { liveCloudFetch } from '../lib/liveCloudFetch';
import type { MeasuredStatus } from '../../shared/vehicleCardModel';

/**
 * CIV-2033: how late or early the open card's vehicle left its last stop, measured like History by the cloud reader
 * (local-api/live-lateness.ts). Read again each time the vehicle reports a new position (`reportedAt`), so the figure
 * follows the map without a timer of its own. Null while loading, when nothing could be measured, or with no card open.
 */
export function useLiveLateness(agency: string | null | undefined, route: string | null | undefined, vehicle: string | null | undefined, reportedAt: number | null | undefined): MeasuredStatus | null {
  const [state, setState] = useState<{ key: string; value: MeasuredStatus | null } | null>(null);
  const key = agency && route && vehicle ? `${agency}|${route}|${vehicle}` : null;
  useEffect(() => {
    if (!agency || !route || !vehicle || !key) return;
    let live = true;
    liveCloudFetch('lateness', { agency, route, vehicle })
      .then(r => (r.ok ? r.json() as Promise<{ measured?: MeasuredStatus | null }> : null))
      .then(d => { if (live) setState({ key, value: d?.measured ?? null }); })
      .catch(() => { if (live) setState(prev => (prev?.key === key ? prev : { key, value: null })); });
    return () => { live = false; };
  }, [agency, route, vehicle, key, reportedAt]);
  // Another vehicle's reading never shows on this card while its own loads.
  return state && state.key === key ? state.value : null;
}
