import { CountSparkline } from '../../../components/Interval/HeadwaySparkline';
import { SidebarCardSection } from '../../../components/Interval/cardUi';
import { SPARKLINE_HOURS } from '../../../../shared/config';
import { LIVE_CARD_TEXT as T } from '../../../../shared/liveWording';
import { joinList } from '../../../../shared/overflowText';
import { hourRange, hourTime } from '../../../../shared/timeText';
import { CARD_NOTICE } from '../../../styles';
import type { LiveTripsToday } from '../../../hooks/useLiveTripsToday';

/** Hours in the chart's order, as ranges: 6, 7, 8 and 11 read "6–9 AM and 11 AM–12 PM". */
export function hourRangesText(hours: readonly number[]): string {
  const at = SPARKLINE_HOURS.map((h, i) => (hours.includes(h) ? i : -1)).filter(i => i >= 0);
  const runs: [number, number][] = [];
  for (const i of at) { const last = runs.at(-1); if (last && last[1] === i - 1) last[1] = i; else runs.push([i, i]); }
  const start = SPARKLINE_HOURS[0];
  return joinList(runs.map(([a, b]) => hourRange(start + a, start + b + 1)));
}

/**
 * CIV-5473 (Ryan picked 1): the Live card's chart, the route's real trips by the hour each set off, growing through the day.
 * Grey, since a bar is a count and not a frequency; hours to come are empty, and an hour with too few recordings is named
 * under the chart, so it never reads as an hour without service. Nothing from the schedule is drawn here.
 */
export default function LiveTripsTodayChart({ day }: { day: LiveTripsToday | null }) {
  if (!day) return null;
  const counted = Object.fromEntries(Object.entries(day.trips).filter(([h]) => !day.notRecorded.includes(Number(h)))) as Record<number, number>;
  const any = Object.values(counted).some(n => n > 0);
  if (!any && !day.notRecorded.length) return null;
  return (
    <div data-testid="live-trips-today">
      <SidebarCardSection label={T.tripsTitle} end={T.soFar} first>
        {any && <CountSparkline countByHour={counted} color="var(--text-muted)" title={T.tripsTitle} hourTitle={h => T.hourTrips(hourTime(h % 24), counted[h])} underHeading />}
        {day.notRecorded.length > 0 && <p className={CARD_NOTICE}>{T.notRecorded(hourRangesText(day.notRecorded))}</p>}
      </SidebarCardSection>
    </div>
  );
}
