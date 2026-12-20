import { headwayEvery } from '../headwayText.js';
import { countText } from '../numberText.js';
import { PERIOD_IN_SENTENCE } from '../periodWords.js';
import type { PeriodKey } from '../rules/periods.js';

/**
 * CIV-5991 (Ryan picked 1). His approved words, kept: "On weekday middays a bus came about every 11 min, against 10 scheduled. Buses fall
 * behind the [schedule] as the day goes on, so most trips count as late." The one word in brackets is TEXT.md's rule, "Schedule",
 * not its synonym, in all rider-facing text "including approved texts" (Ryan, CIV-1079, CIV-1160). Only the vehicle word changes with the route's mode, taken
 * from the shared vehicle word by mode (vehicleModeWords in shared/format.ts, passed in by the caller: "a train", "Trains"), and
 * "most" or "many", never the percentage: the Late row under it has that.
 * Kept apart from live.ts because shared/liveDashboard.ts reads it through a ".js" import (the scripts' Node graph), and
 * live.ts's own imports carry no file extensions; for the same reason the caller passes the vehicle words in.
 */
export const nearNormalSpacingLateText = (o: { band: PeriodKey | 'all'; recordedGapMin: number; scheduledGapMin: number; mostLate: boolean; fallsBehind: boolean; vehicle: { one: string; many: string } }): string => {
  const when = o.band === 'all' ? 'On weekdays' : o.band === 'midday' ? 'On weekday middays' : `On weekdays ${PERIOD_IN_SENTENCE[o.band]},`;
  const late = o.mostLate ? 'most' : 'many';
  return `${when} a ${o.vehicle.one.toLowerCase()} came about ${headwayEvery(Math.round(o.recordedGapMin))}, against ${countText(o.scheduledGapMin)} scheduled. ${
    o.fallsBehind ? `${o.vehicle.many} fall behind the schedule as the day goes on, so ${late} trips count as late.` : `${late[0].toUpperCase()}${late.slice(1)} trips still count as late.`}`;
};
