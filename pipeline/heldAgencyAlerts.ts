/**
 * CIV-5460 (Strategy's CIV-5454 review, gap 1 and 2): nothing raised an agency held by the release gate whose kept
 * timetable was about to end (MBTA ended 12-12 behind a 12-07 refusal), and holds were never re-raised as they aged (28
 * open, some since 11-02). The daily feed check lists both: held agencies whose kept timetable ends within
 * HELD_ALERT_DAYS (or has ended), and holds older than HELD_ALERT_DAYS.
 */
import { addDaysYmd } from '../shared/ymdDates';
import { heldRefreshStatus } from './refreshMeta';

/** How far ahead a held agency's kept timetable end is raised, and how old a hold gets before it is raised again. */
export const HELD_ALERT_DAYS = 14;

export interface HeldAgency { slug: string; refusedFeedSha256?: string | null; refusedSince?: string | null; lastFeedExpiry?: string | null }
export interface HeldAlert { slug: string; status: 'held' | 'held, expired'; keptEnds: string | null; heldSince: string | null; endingSoon: boolean; longHeld: boolean }

/** Every held agency that is ending soon or long held, ending-soonest first. */
export function heldAgencyAlerts(agencies: readonly HeldAgency[], todayYmd: string, days = HELD_ALERT_DAYS): HeldAlert[] {
  const horizon = addDaysYmd(todayYmd, days);
  const ageLimit = addDaysYmd(todayYmd, -days);
  const out: HeldAlert[] = [];
  for (const a of agencies) {
    const status = heldRefreshStatus(a, todayYmd);
    if (!status) continue;
    const keptEnds = a.lastFeedExpiry ?? null;
    const heldSince = a.refusedSince ?? null;
    const endingSoon = keptEnds != null && keptEnds <= horizon;
    // A hold from before CIV-5460 has no recorded start: it counts as long held, so it is raised until it is cleared.
    const longHeld = heldSince == null || heldSince < ageLimit;
    if (endingSoon || longHeld) out.push({ slug: a.slug, status, keptEnds, heldSince, endingSoon, longHeld });
  }
  return out.sort((x, y) => Number(y.endingSoon) - Number(x.endingSoon) || String(x.keptEnds).localeCompare(String(y.keptEnds)) || x.slug.localeCompare(y.slug));
}

const ymdText = (ymd: string | null) => (ymd ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : 'not recorded');

/** The issue body: one table, ending-soon rows first. */
export function heldAlertsMarkdown(alerts: readonly HeldAlert[], todayYmd: string): string {
  if (!alerts.length) return `No held agency ends within ${HELD_ALERT_DAYS} days or has been held over ${HELD_ALERT_DAYS} days (${ymdText(todayYmd)}).`;
  return [
    `Agencies the release gate is holding on their last good timetable (${ymdText(todayYmd)}). Each needs its newer feed looked at: the gate's reasons are in the refresh run that refused it.`,
    '',
    '| Agency | Status | Kept timetable ends | Held since | Why listed |',
    '|---|---|---|---|---|',
    ...alerts.map(a => `| ${a.slug} | ${a.status} | ${ymdText(a.keptEnds)} | ${ymdText(a.heldSince)} | ${[a.endingSoon && (a.status === 'held, expired' ? 'kept timetable has ended' : `ends within ${HELD_ALERT_DAYS} days`), a.longHeld && `held over ${HELD_ALERT_DAYS} days`].filter(Boolean).join('; ')} |`),
  ].join('\n');
}
