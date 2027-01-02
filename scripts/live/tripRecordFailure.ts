/**
 * CIV-7602: says why an agency's trip record stopped (live-trip-record.sh calls it when a step fails).
 *
 *   npx tsx scripts/live/tripRecordFailure.ts --slug <agency> --step <name> --review <dir> --label <agency n/N>
 *
 * The run log is public (#1811), so stdout gets a count and no name. The agency, the days and the reason go to the file
 * $TRIP_RECORD_REASONS names, which tell-quiet-failures.ts puts in the private issue. That issue closes itself once the day is out of the
 * window, so each day not saved also goes to $TRIP_RECORD_UNSAVED, for a private note that is closed only by hand (CIV-8098).
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ranDirectly } from '../lib/ranDirectly.ts';
import { LIVE_RAW_KEPT_DAYS } from '../../shared/rules/live';
import type { WindowDayMatch } from './live-gtfs-for-window';
import { leaveDaysOut } from './tripRecordDaysLeftOut';

/** The most of a step's own last line the issue shows. */
const MAX_REASON = 300;

/** What an analysis can stop on, in words safe for the public log (CIV-7398): the error's own text can name a route or a file. */
const KNOWN_CAUSES: readonly [RegExp, string][] = [
  [/Measured on another day's timetable/, "measured on another day's timetable"],
  [/Cannot create a string longer than/, 'a file too big to read at once'],
  [/heap out of memory/, 'out of memory'],
];

/** Why no day was built: the routes the analysis left out, counted, and the known causes in its log. */
function leftOut(routes: number, analyseLog: string): string | null {
  if (!routes) return null;
  const causes = KNOWN_CAUSES.map(([is, words]) => ({ words, n: analyseLog.split('\n').filter(l => is.test(l)).length })).filter(c => c.n);
  return `routes the analysis left out: ${routes}; errors in its log: ${causes.map(c => `${c.words} ${c.n}`).join(', ') || 'none it knows'}`;
}

/** The private reason and the public count. `days`: the timetable step's report, where it wrote one; `log`: the step's output; `analysis`: what the analysis before a build left out. */
export function tripRecordFailure(slug: string, step: string, days: readonly WindowDayMatch[] | null, log: string, analysis?: { routes: number; log: string }): { reason: string; count: string | null } {
  const bad = step === 'timetable' ? (days ?? []).filter(d => d.problem) : [];
  if (bad.length) {
    return {
      reason: `${slug}, ${step}: ${bad.map(d => `${d.date} ${d.matched} of ${d.total} trips in the timetable (${d.problem})`).join('; ')}`,
      count: `${bad.length} of ${days!.length} days can't be checked against a timetable`,
    };
  }
  const last = log.split('\n').map(l => l.trim()).filter(Boolean).at(-1) ?? 'no output';
  return { reason: `${slug}, ${step}: ${last.slice(0, MAX_REASON)}`, count: step === 'build' && analysis ? leftOut(analysis.routes, analysis.log) : null };
}

/** One line a day that failed its timetable check: "<agency> <date>: <what was found>; <what to do, and by when>". */
export function unsavedDays(slug: string, days: readonly WindowDayMatch[]): string[] {
  const until = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + LIVE_RAW_KEPT_DAYS * 86400000).toISOString().slice(0, 10);
  return days.filter(d => d.problem).map(d => `${slug} ${d.date}: ${d.matched} of ${d.total} trips in the timetable (${d.problem}). Look for the day's timetable, then record the day or list it in scripts/live/tripRecordDaysLeftOut.ts, before its recordings are deleted around ${until(d.date)}`);
}

/** CIV-6543: the same lines for Studio's Live files, without the days already looked into and listed (tripRecordDaysLeftOut.ts). */
export const daysToNote = (slug: string, days: readonly WindowDayMatch[]): string[] => unsavedDays(slug, leaveDaysOut(slug, days));

function main(): void {
  const args: Record<string, string> = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1] ?? '';
  const text = (name: string) => { const p = join(args.review, name); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };
  const match = text('timetable-match.json');
  const days = match ? (JSON.parse(match) as { days: WindowDayMatch[] }).days : null;
  const { reason, count } = tripRecordFailure(args.slug, args.step, days, text(`${args.step}.log`),
    { routes: new Set(text('analyze-failed.txt').split('\n').map(r => r.trim()).filter(Boolean)).size, log: text('analyse.log') });
  if (count) console.log(`${args.label}: ${count}`);
  if (process.env.TRIP_RECORD_REASONS) appendFileSync(process.env.TRIP_RECORD_REASONS, `${reason}\n`);
  if (process.env.TRIP_RECORD_UNSAVED && args.step === 'timetable') appendFileSync(process.env.TRIP_RECORD_UNSAVED, unsavedDays(args.slug, days ?? []).map(l => `${l}\n`).join(''));
}

if (ranDirectly(import.meta.url)) main();
