import { headwayEvery } from '../headwayText.js';
import { countText } from '../numberText.js';
import { PERIOD_IN_SENTENCE } from '../periodWords.js';
import type { PeriodKey } from '../rules/periods.js';

/**
 * CIV-5991 (Ryan picked 1). The approved draft: "On weekday middays a bus came about every 11 min, against 10 scheduled. Buses fall
 * behind the timetable as the day goes on, so most trips count as late." It says "trips" where the draft says "buses", since the
 * same line reads for rail (San Francisco's J), and "most" or "many", never the percentage: the Late row under it has that.
 * Kept apart from live.ts because shared/liveDashboard.ts reads it through a ".js" import (the scripts' Node graph), and
 * live.ts's own imports carry no file extensions.
 */
export const nearNormalSpacingLateText = (o: { band: PeriodKey | 'all'; recordedGapMin: number; scheduledGapMin: number; mostLate: boolean; fallsBehind: boolean }): string => {
  const when = o.band === 'all' ? 'On weekdays' : o.band === 'midday' ? 'On weekday middays' : `On weekdays ${PERIOD_IN_SENTENCE[o.band]},`;
  const late = o.mostLate ? 'most' : 'many';
  return `${when} trips came about ${headwayEvery(Math.round(o.recordedGapMin))}, against ${countText(o.scheduledGapMin)} scheduled. ${
    o.fallsBehind ? `They fall behind the schedule as the day goes on, so ${late} count as late.` : `${late[0].toUpperCase()}${late.slice(1)} still count as late.`}`;
};
