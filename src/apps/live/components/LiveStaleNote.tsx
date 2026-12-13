import { useEffect, useState } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { liveLocationsUpdatedAt } from '../../../../shared/noticeCopy';
import { RIGHT_NOW_STALE_SEC, agencyTime } from './LiveRoutePerformance';
import { CARD_NOTE } from '../../../styles';

/**
 * CIV-3047 B: when the route's vehicles last reported (epoch seconds), once that is more than RIGHT_NOW_STALE_SEC ago;
 * null while they are reporting. A report stamped later than now (a feed clock running ahead) counts as now, so the time
 * shown is never later than the card's own clock.
 */
export function staleReportSec(vehicles: ReadonlyArray<Pick<LiveVehicle, 'tsEpoch'>>, nowMs: number): number | null {
  const nowSec = nowMs / 1000;
  const newest = Math.max(0, ...vehicles.map(v => (v.tsEpoch != null && v.tsEpoch > 0 ? Math.min(v.tsEpoch, nowSec) : 0)));
  if (!newest) return null;
  return nowSec - newest > RIGHT_NOW_STALE_SEC ? newest : null;
}

/**
 * CIV-5253 (Ryan, 2026-12-12, on the clock icon: "I dont like this icon its ugly"; picked 1, "1"): a grey line under the
 * Live route card's name, "Locations last updated at 2:04 PM", only while the route's vehicles haven't reported recently,
 * on the agency's clock. It replaced CIV-3047 B's clock icon. Checked every 30 s, as "Right now" is.
 */
export default function LiveStaleNote({ slug, vehicles }: { slug: string; vehicles: ReadonlyArray<Pick<LiveVehicle, 'tsEpoch'>> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [vehicles]);
  const at = staleReportSec(vehicles, now);
  if (at == null) return null;
  return <p className={`${CARD_NOTE} mt-0.5`} data-testid="live-stale-note">{liveLocationsUpdatedAt(agencyTime(slug, new Date(at * 1000)))}</p>;
}
