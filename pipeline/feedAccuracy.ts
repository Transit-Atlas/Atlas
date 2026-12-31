/**
 * CIV-3312: the weekly feed-accuracy list, as pure functions of what each check already reports. Nothing here reads
 * files, the network or Atlas state, so the same checks can run on any feed and its reports (design note: a pure
 * function of the new feed and an optional baseline). scripts/audit/weekly-feed-accuracy.ts gathers the inputs.
 *
 * It combines what already runs: release-gate holds (config/release-gate-holds.json), Atlas's suspicious-trip warnings
 * W090–W093 (validateGtfs, through audit-current-gtfs), MobilityData's GTFS Validator on feeds that changed this week
 * (a few codes only, shared/rules/feedAccuracy.ts), expired timetables, the agency identity audit, the expired-sources
 * audit and the reported-problems watch.
 */
import { FEED_ACCURACY_CHANGED_DAYS, FEED_ACCURACY_EXAMPLES, TRIP_WARNINGS_THE_VALIDATOR_REPEATS, VALIDATOR_LIST_CODES } from '../shared/rules/feedAccuracy';
import { TRIP_FLAG_CODES } from './tripFlags';
import type { ValidationIssue } from './validation';
import type { GateHold } from './gateHoldLog';

/** The parts of MobilityData's report.json the list reads. */
export interface ValidatorReport { notices?: Array<{ code: string; severity?: string; totalNotices: number; sampleNotices?: Array<Record<string, unknown>> }> }
export interface ValidatorFinding { code: string; total: number; trips: string[]; examples: string[] }

const TRIP_WARNING_CODES = new Set(Object.values(TRIP_FLAG_CODES));

/** One sample notice in a line a person can check against the timetable. */
function validatorExample(s: Record<string, unknown>): string {
  const trip = s.tripId != null ? `trip ${s.tripId}` : '';
  const stops = s.stopName1 != null && s.stopName2 != null ? `${s.stopName1} to ${s.stopName2}` : '';
  const speed = typeof s.speedKph === 'number' ? `${Math.round(s.speedKph)} km/h` : '';
  return [trip, stops, speed].filter(Boolean).join(': ') || JSON.stringify(s);
}

/** The listed codes in one validator report, each with its total, the trips its samples name and a few examples. */
export function validatorFindings(report: ValidatorReport, codes: readonly string[] = VALIDATOR_LIST_CODES): ValidatorFinding[] {
  return (report.notices ?? []).filter(n => codes.includes(n.code) && n.totalNotices > 0).map(n => {
    const samples = n.sampleNotices ?? [];
    return {
      code: n.code, total: n.totalNotices,
      trips: [...new Set(samples.map(s => s.tripId).filter((t): t is string => typeof t === 'string'))],
      examples: samples.slice(0, FEED_ACCURACY_EXAMPLES).map(validatorExample),
    };
  });
}

/** The trip an Atlas trip warning's example names ("trip 123 on route 5: …"), or null. */
export const exampleTrip = (example: string): string | null => /^trip (\S+) on route /.exec(example)?.[1] ?? null;

/**
 * Atlas's suspicious-trip warnings (W090–W093) for one feed, without what the validator already lists for the same trips:
 * a W091 or W093 example whose trip the validator's matching notice names is dropped, and a warning left with no
 * example is dropped whole. Each kept warning says how many examples the validator already covered.
 */
export function tripWarningsBesidesValidator(issues: readonly ValidationIssue[], validator: readonly ValidatorFinding[] | null): Array<ValidationIssue & { alsoInValidator: number }> {
  const out: Array<ValidationIssue & { alsoInValidator: number }> = [];
  for (const issue of issues) {
    if (!TRIP_WARNING_CODES.has(issue.code)) continue;
    const repeats = TRIP_WARNINGS_THE_VALIDATOR_REPEATS[issue.code];
    if (!validator || !repeats) { out.push({ ...issue, alsoInValidator: 0 }); continue; }
    const covered = new Set(validator.filter(f => repeats.includes(f.code)).flatMap(f => f.trips));
    const examples = issue.examples ?? [];
    const kept = examples.filter(e => { const t = exampleTrip(e); return !t || !covered.has(t); });
    if (examples.length && !kept.length) continue;
    out.push({ ...issue, examples: kept, alsoInValidator: examples.length - kept.length });
  }
  return out;
}

/** "YYYYMMDD" or "YYYY-MM-DD" within `days` days before `today` (YYYY-MM-DD). */
export function withinDays(date: string | null | undefined, today: string, days = FEED_ACCURACY_CHANGED_DAYS): boolean {
  if (!date) return false;
  const iso = /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : date.slice(0, 10);
  const diff = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${iso}T00:00:00Z`)) / 86_400_000;
  return diff >= 0 && diff <= days;
}

/** Agencies whose timetable changed within the window: the feeds the validator runs on. */
export const changedAgencies = <A extends { slug: string; timetableChangedAt?: string | null }>(agencies: readonly A[], today: string): A[] =>
  agencies.filter(a => withinDays(a.timetableChangedAt, today));

/** Holds that kept an agency's new feed out of a release within the window. */
export const recentHolds = (holds: readonly GateHold[], today: string): GateHold[] =>
  holds.filter(h => h.outcome === 'held' && withinDays(h.lastHeld, today));

export interface WeeklyAccuracyInput {
  today: string;
  /** A name for each slug. */
  names: Record<string, string>;
  holds: readonly GateHold[] | null;
  expired: ReadonlyArray<{ slug: string; expiredOn: string; daysExpired: number }> | null;
  /** Each feed's validateGtfs issues (audit-current-gtfs), by slug. */
  tripWarnings: Record<string, readonly ValidationIssue[]> | null;
  /** The validator's findings on changed feeds, by slug; a slug with [] ran clean. */
  validator: Record<string, readonly ValidatorFinding[]> | null;
  identity: ReadonlyArray<{ slug: string; hidden?: boolean; wrongPlace?: string | null; nameMismatch?: string | null; placeUnchecked?: string }> | null;
  expiredSources: ReadonlyArray<{ slug: string; classification: string }> | null;
  reportedProblems: { trackingIssue: number; count: number } | null;
  /** Why an input is missing (a check that failed or was skipped), by section key. */
  notRun?: Partial<Record<'holds' | 'expired' | 'tripWarnings' | 'validator' | 'identity' | 'expiredSources', string>>;
}

const name = (input: WeeklyAccuracyInput, slug: string) => (input.names[slug] ? `${input.names[slug]} (\`${slug}\`)` : `\`${slug}\``);

/** The list as one GitHub issue body. */
export function weeklyAccuracyMarkdown(input: WeeklyAccuracyInput): string {
  const out: string[] = [
    `# Weekly feed-accuracy list, ${input.today}`,
    '',
    'Agencies whose feeds need a look, from the checks Atlas already runs. Nothing here changes data or blocks a release.',
  ];
  const section = (title: string, key: keyof NonNullable<WeeklyAccuracyInput['notRun']> | null, lines: string[] | null) => {
    out.push('', `## ${title}`, '');
    if (lines == null) out.push(`Not run this week${key && input.notRun?.[key] ? `: ${input.notRun[key]}` : '.'}`);
    else out.push(...(lines.length ? lines : ['None this week.']));
  };

  section('Held from a release this week', 'holds', input.holds && recentHolds(input.holds, input.today)
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map(h => `- ${name(input, h.slug)}: ${h.check}, held ${h.runs} run${h.runs === 1 ? '' : 's'} since ${h.firstHeld}. ${h.message}`));

  section('On an expired timetable', 'expired', input.expired && input.expired
    .map(r => `- ${name(input, r.slug)}: ended ${r.expiredOn} (${r.daysExpired} days)`));

  const validator = input.validator;
  section("MobilityData's validator, on feeds that changed this week", 'validator', validator && Object.entries(validator)
    .filter(([, f]) => f.length).sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([slug, findings]) => [`- ${name(input, slug)}`, ...findings.flatMap(f => [`  - \`${f.code}\`: ${f.total}`, ...f.examples.map(e => `    - ${e}`)])]));
  if (validator) {
    const clean = Object.values(validator).filter(f => !f.length).length;
    if (clean) out.push('', `${clean} other changed feed${clean === 1 ? '' : 's'} had none of these notices.`);
  }

  section('Suspicious trips (Atlas W090–W093)', 'tripWarnings', input.tripWarnings && Object.entries(input.tripWarnings)
    .map(([slug, issues]) => [slug, tripWarningsBesidesValidator(issues, validator?.[slug] ?? null)] as const)
    .filter(([, w]) => w.length).sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([slug, warnings]) => [`- ${name(input, slug)}`, ...warnings.flatMap(w => [
      `  - ${w.code}: ${w.message}${w.alsoInValidator ? ` (${w.alsoInValidator} example${w.alsoInValidator === 1 ? '' : 's'} also in the validator's list, left out)` : ''}`,
      ...(w.examples ?? []).slice(0, FEED_ACCURACY_EXAMPLES).map(e => `    - ${e}`),
    ])]));

  section('Agency identity', 'identity', input.identity && input.identity
    .filter(r => !r.hidden && (r.wrongPlace || r.nameMismatch || r.placeUnchecked))
    .map(r => `- ${name(input, r.slug)}: ${[r.wrongPlace, r.nameMismatch, r.placeUnchecked && `not checked, its live files couldn't be read (${r.placeUnchecked})`].filter(Boolean).join('; ')}`));

  section("Expired agencies' feed sources", 'expiredSources', input.expiredSources && Object.entries(Object.groupBy(input.expiredSources, r => r.classification))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([classification, rows]) => `- ${classification}: ${rows!.map(r => name(input, r.slug)).join(', ')}`));

  out.push('', '## Reported problems', '');
  out.push(input.reportedProblems
    ? `${input.reportedProblems.count} reported problems are watched each Monday on #${input.reportedProblems.trackingIssue}.`
    : 'Not run this week.');
  return out.join('\n') + '\n';
}

/** GitHub refuses an issue body over 65,536 characters (run 46567846353: "Body is too long"). */
export const GITHUB_ISSUE_BODY_MAX = 65_536;

/** The list cut at a line to fit one issue body, with a note pointing to the full list on the run page. */
export function fitIssueBody(markdown: string, runUrl?: string, max = GITHUB_ISSUE_BODY_MAX): string {
  if (markdown.length <= max) return markdown;
  const note = `\n…\n\nThe list is longer than one GitHub issue holds; the full list is on ${runUrl ? `[this week's run page](${runUrl})` : "this week's run page"}.\n`;
  const cut = markdown.lastIndexOf('\n', max - note.length);
  return markdown.slice(0, Math.max(cut, 0)) + note;
}
