import { useState, type MouseEvent } from 'react';
import { MODE_LABEL } from '../../../shared/noticeCopy/audiencePages';
import { modeLabel } from '../../../shared/modes';
import { vehiclesWord } from '../../../shared/modeVehicles';
import { countText } from '../../../shared/numberText';
import { capitalizeFirst } from '../../../shared/headwayText';
import { SPARKLINE_HOURS, type PeriodKey } from '../../../shared/config';
import { HOUR_TO_PERIOD, periodValuesByHour } from '../../../shared/sparklinePeriods';
import { STUDIO_REDESIGN_TEXT, fleetHourCountText, fleetNetworkText, fleetNetworkTitle, fleetPeriodCountText, notOnTripRows, scheduledAtText, FLEET_MODE_TEXT } from '../../../shared/studioWording';
import type { StudioDay, StudioVehiclesFile } from '../../../shared/studioVehicles';
import DataTable, { mutedCell } from '../../components/ui/DataTable';
import { CountSparkline } from '../../components/Interval/HeadwaySparkline';
import { CardSectionLabel } from '../../components/Interval/cardUi';
import { CARD_NOTE } from '../../styles';
import { CHANGE_COLOR } from './fleetModel';
import { modeScheduledByHour, modeScheduledByPeriod, type ModeCount } from './fleetModes';
import type { NetworkCount } from './useNetworkInService';
import { FleetNowTable } from './Fleet';

/**
 * CIV-4421: Fleet for an agency running more than one mode: one row per mode (the shared mode labels, shared/modes.ts), each
 * with its own in-service and scheduled counts, and no combined total (Ryan picked 1: a train is several cars, a bus one).
 * In service comes from the recorder's per-mode count (NetworkCount.byMode), passed only while the Time choice is Now;
 * a mode with no positions in the feed (the TTC subway) keeps its scheduled count and its in-service cell reads "No data".
 * A count recorded before the per-mode split keeps the old whole-network row above the table, so the panel still shows
 * what is on the road. The chart above follows one mode at a time: the first row's, or the hovered row's.
 */
export default function FleetModePanel({ vehicles, period, setPeriod, modes, scheduled, scheduledHour = null, day = 'Weekday', runningNow }: {
  /** The day the chart reads (fleetChartDay, CIV-6391). */
  day?: StudioDay;
  /** The clock hour `scheduled` is for, where it is that hour's own count (CIV-6391): the Scheduled header's hover names it. */
  scheduledHour?: number | null;
  vehicles: StudioVehiclesFile; period: PeriodKey; setPeriod: (p: PeriodKey) => void; modes: readonly number[];
  /** Each mode's vehicles the schedule runs at the shown time (null where the file has no counts for the agency's service day). */
  scheduled: readonly ModeCount[] | null;
  runningNow: NetworkCount | null;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [hoverHour, setHoverHour] = useState<number | null>(null);
  const shown = hovered ?? modes[0];
  const word = vehiclesWord([shown]);
  const counts = modeScheduledByPeriod(vehicles, shown, day);
  // Each hour's own figure where the file has them (at half past the hour), else its time of day's figure, as before.
  const hourly = modeScheduledByHour(vehicles, shown, day);
  const fallbackByHour = periodValuesByHour(counts);
  const chartByHour = Object.fromEntries(SPARKLINE_HOURS.map(h => [h, hourly[h] ?? fallbackByHour[h]]));
  const periodLine = (p: PeriodKey) => (counts[p] == null ? undefined : FLEET_MODE_TEXT.chartLine(modeLabel(shown), fleetPeriodCountText(p, counts[p]!, word)));
  const hourTitle = (h: number) => { const n = hourly[h]; return n != null ? FLEET_MODE_TEXT.chartLine(modeLabel(shown), fleetHourCountText(n, word, h)) : periodLine(HOUR_TO_PERIOD[h] as PeriodKey); };
  const byMode = runningNow?.byMode;
  const N = fleetNetworkText(modes);
  const R = STUDIO_REDESIGN_TEXT;
  const quiet = new Set(['noTrip', 'atGarage']);
  const rows = [
    ...modes.map(m => {
      const sched = scheduled?.find(x => x.mode === m)?.scheduled;
      // The recorder lists only modes with a vehicle on a trip: a mode it doesn't list has no live positions now (the TTC subway).
      const live = byMode?.[m];
      return { key: String(m), mode: m as number | null, label: modeLabel(m), live: byMode ? (live == null ? <span className="whitespace-nowrap">{mutedCell(FLEET_MODE_TEXT.noPositions)}</span> : countText(live)) : '', sched: countText(sched ?? 0) };
    }),
    // Vehicles with no trip have no route, so no mode: their quieter rows stay whole-network, under the modes (CIV-2939).
    ...(byMode && runningNow?.noTrip != null ? notOnTripRows(runningNow.noTrip, runningNow.atGarage).map(r => ({ key: r.key, mode: null, label: capitalizeFirst(r.label), live: countText(r.n), sched: '' })) : []),
  ];
  const over = (e: MouseEvent) => {
    const tr = (e.target as HTMLElement).closest('tbody tr');
    const row = tr?.parentElement ? rows[[...tr.parentElement.children].indexOf(tr)] : undefined;
    setHovered(row?.mode ?? null);
  };
  return (
    <>
      {/* CIV-6205: with no table below (a file without the service day's counts, CIV-6391), the chart's own title names the mode
          it follows and the day it is for: the weekday schedule. */}
      {!byMode && !scheduled && <CardSectionLabel>{FLEET_MODE_TEXT.chartTitle(modeLabel(shown))}</CardSectionLabel>}
      <CountSparkline countByHour={chartByHour} color={CHANGE_COLOR.same} label={word} period={period} periodOnHoverOnly title={R.scheduledByPeriod} hourTitle={hourTitle} onPeriodChange={p => setPeriod(p as PeriodKey)} onHourHover={setHoverHour} />
      {/* No line until an hour is hovered: at rest it would only repeat the shown mode's Scheduled figure below. */}
      <p className={`m-0 mb-2 ${CARD_NOTE}`} aria-live="polite">{(hoverHour != null ? hourTitle(hoverHour) : undefined) ?? '\u00a0'}</p>
      {!byMode && <FleetNowTable modes={modes} runningNow={runningNow} scheduled={null} />}
      {/* CIV-6205: with neither figure (a picked time on a weekend) the table steps aside too, never a list of mode names alone. */}
      {(byMode || scheduled) && <div onMouseOver={over} onMouseLeave={() => setHovered(null)}>
        <DataTable caption={fleetNetworkTitle(modes)} layout="fill" rows={rows} rowKey={r => r.key} rowMuted={r => quiet.has(r.key)} columns={[
          { key: 'label', header: MODE_LABEL, rowHeader: true, width: 9, className: 'font-normal', cell: r => r.label },
          ...(byMode ? [{ key: 'live', header: <span className="block text-right">{N.inServiceNow}</span>, className: 'text-right', cell: (r: typeof rows[number]) => r.live }] : []),
          // No scheduled figure to show (the file has no counts for this service day): the column is left out, never shown blank.
          ...(scheduled ? [{ key: 'sched', header: <span className="block text-right" title={scheduledAtText(period, scheduledHour)}>{R.scheduledNow}</span>, className: 'text-right', cell: (r: typeof rows[number]) => r.sched }] : []),
        ]} />
      </div>}
    </>
  );
}
