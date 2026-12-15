/**
 * GTFS diagnostic, step 1 (CIV-5804; spec Atlas-Internal docs/roadmap/experiments/GTFS_DIAGNOSTIC.md).
 *
 * Pure report builder for the two-feed check: the release gate's comparison (evaluateAgency), how Atlas had
 * to read the new feed, and the odd-trip warnings MobilityData's validator doesn't repeat. Every finding is a
 * change to confirm against the agency's own plans, never an error and never a pass or fail. The gate keeps its
 * red/yellow levels for its own use; this report leaves them out.
 *
 * Internal wording only: these lines are not on-screen copy (any later page or MCP tool needs Ryan's OK on its words).
 */
import { type GateFlag, type GateFlagName } from './releaseDiffRules.js';
import { type TripFlag, type TripFlagRule } from './tripFlags.js';

export type DiagnosticSection = 'service-changes' | 'reading' | 'odd-trips';

export const DIAGNOSTIC_SECTION_TITLES: Record<DiagnosticSection, string> = {
  'service-changes': 'What service would change',
  reading: 'How Atlas had to read the feed',
  'odd-trips': 'Odd trips',
};

/** Gate checks that describe how the feed reads (dates), not a change between the feeds. */
const READING_GATE_FLAGS = new Set<GateFlagName>(['expired', 'future-start', 'placeholder-expiry']);
/** Gate checks with no meaning here: `added` only says there is no baseline (the report says so itself). */
const SKIPPED_GATE_FLAGS = new Set<GateFlagName>(['added']);

/** The gate's checks, by name, in a reader's words. */
export const GATE_FLAG_TITLES: Record<GateFlagName, string> = {
  drop: 'Routes or stops dropped',
  empty: 'No routes left',
  'mode-lost': 'A mode lost',
  duplicate: 'Matches another agency',
  'headway-shift': 'Frequency halves or doubles on many routes',
  'route-shift': 'Routes changing frequency grade',
  'span-shift': 'Service hours changing',
  'headway-lost': 'Routes losing their weekday frequency',
  'line-lost': 'Lines missing',
  'day-lost': 'A day of service lost',
  'day-shrunk': 'A day of service shrinking',
  expired: 'Service already ended',
  'future-start': 'Timetable starts in the future',
  'placeholder-expiry': 'Placeholder end date',
  added: 'No baseline',
  'wrong-place': 'Stops far from the agency',
  'name-mismatch': 'Agency name differs',
};

/**
 * The trip warnings this report carries: the validator already reports too-fast and backwards times, so those
 * two are left out (spec, "Trip warnings the validator doesn't repeat").
 */
export const DIAGNOSTIC_TRIP_RULES: readonly TripFlagRule[] = ['time-of-day-isolated', 'speed-too-slow', 'stop-far-from-area'];

export const TRIP_RULE_TITLES: Record<TripFlagRule, string> = {
  'time-of-day-isolated': 'A lone trip at an odd hour',
  'speed-too-fast': 'A trip too fast to be real',
  'speed-too-slow': 'A trip too slow to be real',
  'times-backwards': 'Times running backwards',
  'stop-far-from-area': 'A stop far outside the area',
};

export interface Finding {
  section: DiagnosticSection;
  /** The check that fired: a gate flag name, a trip rule or a reading note key. */
  check: string;
  title: string;
  detail: string;
}

/** What Atlas read in the raw tables, before its own reading steps changed anything. */
export interface FeedReading {
  calendarRows: number;
  calendarDateRows: number;
  trips: number;
  tripsWithoutDirection: number;
  routesWithoutDirection: number;
  tripsWithoutHeadsign: number;
  /** Lines published as one route per direction that Atlas merged (ProcessResult.directionSplits). */
  directionSplitsMerged: number;
}

export function readingFindings(reading: FeedReading): Finding[] {
  const out: Finding[] = [];
  const note = (check: string, title: string, detail: string) => out.push({ section: 'reading', check, title, detail });
  if (reading.calendarRows === 0 && reading.calendarDateRows === 0) {
    note('calendar-missing', 'No calendar', 'calendar.txt and calendar_dates.txt are both empty or missing, so no trip has a service date.');
  } else if (reading.calendarRows === 0) {
    note('calendar-from-dates', 'Calendar built from dates only', `calendar.txt is empty or missing; Atlas built the weekly pattern from ${reading.calendarDateRows} calendar_dates.txt rows.`);
  }
  if (reading.tripsWithoutDirection > 0) {
    note('directions-rebuilt', 'Directions rebuilt',
      `${reading.tripsWithoutDirection} of ${reading.trips} trips on ${reading.routesWithoutDirection} routes have no direction_id; Atlas worked out each trip's direction from its stops.`);
  }
  if (reading.tripsWithoutHeadsign > 0) {
    note('headsigns-filled', 'Headsigns filled from last stops', `${reading.tripsWithoutHeadsign} of ${reading.trips} trips have no trip_headsign; Atlas used each trip's last stop.`);
  }
  if (reading.directionSplitsMerged > 0) {
    note('direction-splits-merged', 'Routes split by direction', `${reading.directionSplitsMerged} lines are published as one route per direction; Atlas reads each as one line.`);
  }
  return out;
}

export function gateFindings(flags: readonly GateFlag[]): Finding[] {
  return flags
    .filter(f => !SKIPPED_GATE_FLAGS.has(f.flag))
    .map(f => ({
      section: READING_GATE_FLAGS.has(f.flag) ? 'reading' : 'service-changes',
      check: f.flag,
      title: GATE_FLAG_TITLES[f.flag],
      detail: f.message,
    }));
}

/** At most `perRule` example trips per rule, with the rule's full count in the title line. */
export function tripFindings(flags: readonly TripFlag[], perRule = 5): Finding[] {
  const out: Finding[] = [];
  for (const rule of DIAGNOSTIC_TRIP_RULES) {
    const hits = flags.filter(f => f.rule === rule);
    if (!hits.length) continue;
    const routes = new Set(hits.map(h => h.routeId)).size;
    out.push({
      section: 'odd-trips',
      check: rule,
      title: TRIP_RULE_TITLES[rule],
      detail: `${hits.length} trip${hits.length === 1 ? '' : 's'} on ${routes} route${routes === 1 ? '' : 's'}: ${hits.slice(0, perRule).map(h => `route ${h.routeId}, trip ${h.tripId}: ${h.evidence}`).join('; ')}${hits.length > perRule ? '; ...' : ''}`,
    });
  }
  return out;
}

export interface DiagnosticReport {
  newFile: string;
  baselineFile: string | null;
  slug: string | null;
  todayYmd: string;
  findings: Finding[];
  /** Plain counts for the study: findings per check. */
  counts: Record<string, number>;
}

export function buildDiagnosticReport(opts: {
  newFile: string;
  baselineFile: string | null;
  slug: string | null;
  todayYmd: string;
  gateFlags: readonly GateFlag[];
  reading: FeedReading;
  tripFlags: readonly TripFlag[];
}): DiagnosticReport {
  const findings = [...gateFindings(opts.gateFlags), ...readingFindings(opts.reading), ...tripFindings(opts.tripFlags)];
  const counts: Record<string, number> = {};
  for (const f of findings) counts[f.check] = (counts[f.check] ?? 0) + 1;
  return { newFile: opts.newFile, baselineFile: opts.baselineFile, slug: opts.slug, todayYmd: opts.todayYmd, findings, counts };
}

export function diagnosticMarkdown(report: DiagnosticReport): string {
  const lines = [
    `# GTFS diagnostic: ${report.newFile}`,
    '',
    `Compared with: ${report.baselineFile ?? 'no baseline (only the new feed is read)'}. Read as of ${report.todayYmd}${report.slug ? `, with ${report.slug}'s Atlas settings` : ''}.`,
    '',
    'Each item is a change to confirm against the agency\'s own plans.',
  ];
  for (const section of Object.keys(DIAGNOSTIC_SECTION_TITLES) as DiagnosticSection[]) {
    const items = report.findings.filter(f => f.section === section);
    if (section === 'service-changes' && !report.baselineFile && !items.length) continue;
    lines.push('', `## ${DIAGNOSTIC_SECTION_TITLES[section]}`, '');
    if (!items.length) lines.push('Nothing to confirm.');
    for (const f of items) lines.push(`- **${f.title}** (${f.check}): ${f.detail}`);
  }
  return lines.join('\n') + '\n';
}
