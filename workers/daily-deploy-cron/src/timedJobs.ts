/**
 * CIV-6370: every timed GitHub workflow starts from here, not from its own `schedule:` line. GitHub's scheduler started
 * nothing for 13+ hours on 2026-12-17 and again for 17+ hours from 23:06 UTC that night, which left the daily checks,
 * Live reports and Monday jobs unrun. The Cloudflare cron (src/index.ts, every 15 minutes at :05, :20, :35, :50) starts
 * each job below at its time, once; scripts/ops/schedule-watch.ts starts any job that still has no run 30 minutes after
 * its time (a refused dispatch, a Cloudflare outage while GitHub's own schedule for the watch still fires), so each runs
 * at most once per time whichever scheduler fires. The workflows keep no `schedule:` line (scheduledJobs-6370.test.ts),
 * except refresh-monday.yml (it decides itself whether a refresh is due, CIV-6237) and schedule-watch.yml (the backstop).
 *
 * Times are UTC, on the cron's own minutes. `inputs` make a dispatched run do what the scheduled one did (a hand run
 * defaults to a dry run).
 */
export interface TimedJob {
  workflow: string;
  inputs?: Record<string, string>;
  /** UTC minute: one of the cron's (5, 20, 35, 50). */
  minute: number;
  /** UTC hours. */
  hours: readonly number[];
  /** 0 = Sunday; a weekly job. */
  weekday?: number;
  /** Day of the month; a monthly job. */
  monthDay?: number;
  /** The watch starts a missed one only this long after its time (default CATCH_UP_HOURS, scripts/ops/schedule-watch.ts). */
  catchUpHours?: number;
}

export const CRON_MINUTES = [5, 20, 35, 50] as const;
const MONDAY = 1, WEDNESDAY = 3;
const REAL = { dry_run: 'false' };

const EVERY_HOUR = Array.from({ length: 24 }, (_, h) => h);

export const TIMED_JOBS: readonly TimedJob[] = [
  // Hourly (CIV-8274). The next one is as good as a missed one, so the watch doesn't start it late.
  { workflow: 'site-traffic-check.yml', inputs: REAL, minute: 35, hours: EVERY_HOUR, catchUpHours: 0 },
  // Daily
  { workflow: 'r2-ops-check.yml', inputs: REAL, minute: 50, hours: [6] },
  // CIV-7824: before the Live jobs below, which read yesterday's recordings from the file this makes.
  { workflow: 'live-day-files.yml', inputs: { mode: 'write', scheduled: 'true' }, minute: 35, hours: [8] },
  { workflow: 'live-report-refresh.yml', inputs: { mode: 'publish', scheduled: 'true' }, minute: 20, hours: [11, 14, 19] },
  { workflow: 'health-check.yml', inputs: REAL, minute: 20, hours: [11] },
  // `scheduled`: the 14:xx and 19:xx runs are backups that skip once the day's refresh succeeded (CIV-2177), and Studio's
  // runs keep the STUDIO_LIVE_DAILY switch, as the schedule did. Studio runs after the Live report it reads.
  { workflow: 'studio-live-refresh.yml', inputs: { mode: 'publish', scheduled: 'true' }, minute: 50, hours: [11, 14, 19] },
  // CIV-5823: the lasting trip record for the agencies the TTC's own refresh does not cover; writes only while LIVE_TRIP_RECORD_WRITES is on.
  { workflow: 'live-trip-record.yml', inputs: { mode: 'write', scheduled: 'true' }, minute: 5, hours: [13] },
  { workflow: 'daily-feed-check.yml', inputs: REAL, minute: 5, hours: [14] },
  { workflow: 'data-landed-check.yml', minute: 35, hours: [15] },
  // CIV-7510: rebuilds the Studio cities a map update's own rebuild missed; skips itself while STUDIO_FILES_EACH_UPDATE is off.
  { workflow: 'studio-files-update.yml', inputs: { mode: 'catch-up' }, minute: 50, hours: [15] },
  // Mondays
  { workflow: 'agency-gaps-weekly.yml', minute: 5, hours: [11], weekday: MONDAY },
  { workflow: 'r2-inventory-weekly.yml', minute: 5, hours: [11], weekday: MONDAY },
  { workflow: 'change-record-weekly.yml', minute: 5, hours: [12], weekday: MONDAY },
  { workflow: 'feed-accuracy-weekly.yml', inputs: REAL, minute: 5, hours: [13], weekday: MONDAY },
  { workflow: 'mdb-deprecated-weekly.yml', inputs: REAL, minute: 5, hours: [14], weekday: MONDAY },
  { workflow: 'feed-problem-watch.yml', inputs: REAL, minute: 5, hours: [16], weekday: MONDAY },
  { workflow: 'agent-data-watch.yml', inputs: REAL, minute: 5, hours: [17], weekday: MONDAY },
  // Wednesdays
  { workflow: 'weekly-rebuild-test.yml', minute: 5, hours: [6], weekday: WEDNESDAY },
  // The 1st of the month
  { workflow: 'agency-link-check.yml', inputs: REAL, minute: 5, hours: [14], monthDay: 1 },
];

const onDay = (job: TimedJob, d: Date) =>
  (job.weekday === undefined || d.getUTCDay() === job.weekday) && (job.monthDay === undefined || d.getUTCDate() === job.monthDay);

/** The jobs due at this cron time. */
export function timedJobsAt(ms: number, jobs: readonly TimedJob[] = TIMED_JOBS): TimedJob[] {
  const d = new Date(ms);
  return jobs.filter(j => j.minute === d.getUTCMinutes() && j.hours.includes(d.getUTCHours()) && onDay(j, d));
}

/** A job's latest time at or before `ms` (looks back up to 40 days, enough for a monthly job). */
export function lastDue(job: TimedJob, ms: number): number {
  const d = new Date(ms);
  for (let back = 0; back <= 40; back++) {
    const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
    if (!onDay(job, day)) continue;
    const times = [...job.hours].sort((a, b) => b - a).map(h => day.getTime() + h * 3_600_000 + job.minute * 60_000).filter(t => t <= ms);
    if (times.length) return times[0];
  }
  throw new Error(`${job.workflow}: no time in the last 40 days`);
}
