/**
 * The planner map's stop card, in two labelled groups so the two kinds of figure never read as one (CIV-946): how late
 * vehicles run against their timetable time, and how long a rider waits against the scheduled gaps. The same facts as
 * the strip's stop hover (stopDetail); only the grouping and labels differ. Every heading and line here is wording to
 * confirm with Ryan.
 */
import { DELAY_NOT_MEASURED, EXTRA_WAIT_LABEL, USUALLY_ON_TIME, lateKeyLimit, usuallyOffBy, type OnTimeWords } from '../../../../shared/liveWording';
import { tenth } from '../../../../shared/liveFormat';
import { bunchParts, type RouteStripStop } from './routeStripModel';
import { LIVE_LESS_EXACT_HERE } from '../../../../shared/noticeCopy';
import { percentText } from '../../../../shared/numberText';

export interface CardGroup { heading: string | null; lines: string[] }

export const STOP_CARD_WORDS = {
  vehicles: 'Vehicles vs schedule',
  wait: 'Rider wait at this stop',
  // The late limit from its one source, the map key's words: the agency's own where it publishes one ("more than 5 min", TTC).
  lateShare: (pct: string, window?: OnTimeWords | null) => `${pct} are ${lateKeyLimit(window)} late`,
  // The measures keep the names the switcher and the table use, with the key's approved definitions.
  // Number first (CIV-3185, Ryan's pick A1): "1.2 min extra wait", not "Extra wait: 1.2 min".
  extraWait: (min: string) => `${min} min ${EXTRA_WAIT_LABEL.toLowerCase()} beyond the scheduled gap`,
  noExtraWait: `No ${EXTRA_WAIT_LABEL.toLowerCase()} beyond the scheduled gap`,
  // CIV-4777: number first, no colon (TEXT.md), as extraWait: "7% of gaps too close · 21% too far apart".
  gaps: (close: string, far: string) => `${close} of gaps too close · ${far} too far apart`,
  gapsTotal: (total: string) => `${total} of gaps too close or too far apart`,
  notMeasured: DELAY_NOT_MEASURED,
  lessExact: LIVE_LESS_EXACT_HERE,
} as const;


/** `extraWaitMin`: the stop's extra wait (null where service is less frequent than every 15 min, or not measured).
 *  `window`: the agency's on-time window (the Live file's thresholds), for the late limit. */
export function stopCardGroups(stop: RouteStripStop, extraWaitMin: number | null, window?: OnTimeWords | null): CardGroup[] {
  const W = STOP_CARD_WORDS;
  const vehicles: string[] = [];
  if (stop.n > 0 && stop.delayMin != null) {
    vehicles.push(Math.abs(stop.delayMin) < 0.05 || (stop.delayMin < 0 && stop.timepoint === false) ? USUALLY_ON_TIME : usuallyOffBy(tenth(Math.abs(stop.delayMin)), stop.delayMin > 0 ? 'late' : 'early'));
    if (stop.lateShare != null) vehicles.push(W.lateShare(percentText(stop.lateShare), window));
  } else vehicles.push(W.notMeasured);
  const wait: string[] = [];
  if (extraWaitMin != null) {
    const m = Math.max(0, extraWaitMin);
    wait.push(m < 0.05 ? W.noExtraWait : W.extraWait(tenth(m)));
  }
  // A terminal with no wait figure and no gaps out of line would show the heading over "0% · 0%" alone: left out.
  const parts = (p => (p && p.total === 0 && !wait.length ? null : p))(bunchParts(stop));
  if (parts && stop.bunchedShare != null && stop.gappedShare != null) wait.push(W.gaps(`${parts.bunched}%`, `${parts.tooLong}%`));
  else if (parts) wait.push(W.gapsTotal(`${parts.total}%`));
  return [
    { heading: W.vehicles, lines: vehicles },
    ...(wait.length ? [{ heading: W.wait, lines: wait }] : []),
    ...(stop.uncertain ? [{ heading: null, lines: [W.lessExact] }] : []),
  ];
}
