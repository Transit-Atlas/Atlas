/**
 * CIV-5221: an unchanged feed is reprocessed only when the week the map reads moves (serviceWeekKey), and refreshes run
 * weekly, so lines paused in the read week (NC State Wolfline's term-only routes over the winter break) came back on the
 * map up to six days after their service did. Each refresh records the earliest date a paused line runs again, from the
 * feed's own calendar (laterServiceByRoute's resumingRoutes); the daily feed check refreshes the agency on that date.
 */

/** How long after its resume date an agency is still refreshed for it, when a run was put off (a release was running) or refused. The weekly refresh catches anything later. */
export const RESUME_RERUN_DAYS = 7;

/** The earliest date (YYYYMMDD) any paused route runs again, or null when none is paused. */
export function earliestResumeDate(resumingRoutes: Readonly<Record<string, string>>): string | null {
  const dates = Object.values(resumingRoutes).filter(d => /^\d{8}$/.test(d)).sort();
  return dates[0] ?? null;
}

const ymd = (d: string | null | undefined): string => (d ?? '').replaceAll('-', '');

function addDays(day: string, days: number): string {
  const t = new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8) + days));
  return `${t.getUTCFullYear()}${String(t.getUTCMonth() + 1).padStart(2, '0')}${String(t.getUTCDate()).padStart(2, '0')}`;
}

/**
 * The agencies to refresh today because paused lines resume: the recorded resume date has come (within RESUME_RERUN_DAYS)
 * and the agency hasn't been refreshed since it. The refresh itself then decides by its own unchanged check, so an agency
 * whose read week didn't move costs only a download.
 */
export function agenciesToRerunForResume(
  agencies: ReadonlyArray<{ slug: string; nextResumeDate?: string | null; lastRefreshedAt?: string | null }>,
  todayYmd: string,
): Array<{ slug: string; resumeDate: string }> {
  const earliest = addDays(todayYmd, -RESUME_RERUN_DAYS);
  return agencies.flatMap(a => {
    const resume = ymd(a.nextResumeDate);
    if (!/^\d{8}$/.test(resume) || resume > todayYmd || resume < earliest) return [];
    if (ymd(a.lastRefreshedAt) >= resume) return [];
    return [{ slug: a.slug, resumeDate: resume }];
  });
}
