/** CIV-5219: the refresh's new-schedule check for a red headway-shift (Ryan, 2026-12-12: "But 1"). */
import '../loadEnv.js';
import { r2GetArchiveBuffer } from '../r2.js';
import { mapBuiltAt } from '../usualWeekAfterEnd.js';
import { formatPeriod, isNewStartedPeriod, zipSchedulePeriod } from '../schedulePeriod.js';
import { runNow } from '../../shared/runClock.js';
import type { NewPeriodSource } from '../releaseDiffChecks.js';
import type { AgencyEntry } from './types.js';

/**
 * Compare the schedule period the live figures were read from (the live archived zip, as of the live refresh's date)
 * with the new zip's (as of this run). A different period that has started by the run date is the agency's new
 * schedule: the headway-shift goes through as yellow (releaseDiffChecks.acceptNewPeriod). Null when the live zip or
 * its refresh date is unknown, either period can't be read, or the period is the same, so the hold stays for Ryan.
 * The main feed alone, as the same-season check reads it. Read-only; any failure leaves the hold as it was.
 */
export async function newPeriodCheck(
  live: Pick<AgencyEntry, 'slug' | 'lastRawArchiveKey' | 'lastRefreshedAt' | 'copyBuiltAt' | 'excludeRouteShortNames'>,
  buf: Buffer,
  todayYmd: string,
  writeLog: (msg: string) => void,
): Promise<NewPeriodSource | null> {
  try {
    const refreshedAt = mapBuiltAt(live);
    if (!live.lastRawArchiveKey || !refreshedAt) return null;
    const liveBuf = await r2GetArchiveBuffer(`gtfs/archive/${live.slug}/${live.lastRawArchiveKey}.zip`);
    if (!liveBuf) return null;
    const livePeriod = await zipSchedulePeriod(liveBuf, new Date(`${refreshedAt.slice(0, 10)}T12:00:00Z`), live.excludeRouteShortNames);
    const nextPeriod = await zipSchedulePeriod(buf, runNow(), live.excludeRouteShortNames);
    const passes = isNewStartedPeriod(livePeriod, nextPeriod, todayYmd);
    writeLog(`\n  [info] new schedule: live ${livePeriod ? formatPeriod(livePeriod) : '?'} (as of ${refreshedAt}), new ${nextPeriod ? formatPeriod(nextPeriod) : '?'}: ${passes ? 'a different period that has started' : 'not a new started period'}\n  `);
    return passes ? { live: formatPeriod(livePeriod!), next: formatPeriod(nextPeriod!) } : null;
  } catch (err) {
    writeLog(`\n  [warn] new schedule: check failed (${err instanceof Error ? err.message : err})\n  `);
    return null;
  }
}
