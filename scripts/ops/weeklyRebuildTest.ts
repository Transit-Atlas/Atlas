/**
 * CIV-6047: what the weekly test rebuild says. Pure helpers: the result line, and the report kept in Atlas-Internal
 * (docs/operations/WEEKLY_REBUILD_TEST.md), newest week first. The comparison is scripts/ops/weekly-rebuild-test.ts;
 * the job is .github/workflows/weekly-rebuild-test.yml. Nothing here publishes or opens an issue.
 */
import type { Diff, Kind } from '../audit/compare-dry-runs';

export interface AgencyOutcome { slug: string; status?: string; reason?: string }

export interface RebuildResult {
  /** Agencies compared with the live release. */
  compared: number;
  /** Agencies with any route row that would read differently. */
  changed: string[];
  /** The changed agencies with another frequency, trip count, night value or colour on a route. */
  figures: string[];
  /** What changes at the other agencies (stop and card details), with how many agencies each touches, most first. */
  otherDetails: [string, number][];
  /** Route rows that would take another colour. */
  recoloured: Diff[];
  /** Route rows that would be drawn for the first time, or no longer. */
  rowsAddedOrGone: number;
  ended: AgencyOutcome[];
  refused: AgencyOutcome[];
  failed: AgencyOutcome[];
}

/** The reprocess's own words when an agency's newest zip is past its last service day (releaseDiffGate's `expired`). */
const ENDED = /service ended \d{8}/;

/** The differences a planner would see in a route's own figures. */
const FIGURE_KINDS: ReadonlySet<Kind> = new Set<Kind>(['headways', 'map colours', 'trip counts', 'night values']);

export function readResult(diffs: readonly Diff[], compared: number, agencies: readonly AgencyOutcome[]): RebuildResult {
  const rows = diffs.filter(d => d.kind !== 'release gate');
  const colours = rows.filter(d => d.kind === 'map colours');
  const refused = agencies.filter(a => a.status === 'refused');
  const figures = new Set(rows.filter(d => FIGURE_KINDS.has(d.kind)).map(d => d.slug));
  const details = new Map<string, Set<string>>();
  for (const d of rows.filter(row => !figures.has(row.slug))) {
    for (const what of d.what.split(', ')) details.set(what, (details.get(what) ?? new Set()).add(d.slug));
  }
  return {
    compared,
    changed: [...new Set(rows.map(d => d.slug))].sort(),
    figures: [...figures].sort(),
    otherDetails: [...details].map(([what, slugs]): [string, number] => [what, slugs.size]).sort((a, b) => b[1] - a[1]),
    recoloured: colours.filter(d => d.what === 'tier'),
    rowsAddedOrGone: colours.filter(d => d.what === 'row').length,
    ended: refused.filter(a => ENDED.test(a.reason ?? '')),
    refused: refused.filter(a => !ENDED.test(a.reason ?? '')),
    failed: agencies.filter(a => a.status === 'failed'),
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function resultLine(r: RebuildResult): string {
  const colourAgencies = new Set(r.recoloured.map(d => d.slug)).size;
  return [
    `${count(r.changed.length, 'agency', 'agencies')} of ${r.compared} would change`,
    `${count(r.recoloured.length, 'map colour', 'map colours')} would change${r.recoloured.length ? ` (${count(colourAgencies, 'agency', 'agencies')})` : ''}`,
    `${count(r.ended.length + r.refused.length, 'agency', 'agencies')} refused: ${r.ended.length} with an ended schedule, ${r.refused.length} stopped by the release gate`,
    ...(r.failed.length ? [`${count(r.failed.length, 'agency', 'agencies')} failed`] : []),
  ].join('; ') + '.';
}

/** The slugs an earlier week's section named on its "Ended schedules" line, so only new ones stand out. */
export function endedBefore(report: string): Set<string> {
  const line = /^- Ended schedules: (.*)$/m.exec(report)?.[1] ?? '';
  return new Set(line.match(/[a-z0-9-]+/g) ?? []);
}

const MAX_COLOUR_ROWS = 60;
const MAX_NAMED = 40;
const MAX_DETAILS = 5;
const MAX_REASON = 600;
/** A list cut at `max`, saying how many were left out. */
const upTo = (items: readonly string[], max: number) => items.slice(0, max).join(', ') + (items.length > max ? ` and ${items.length - max} more` : '');
const reason = (a: AgencyOutcome) => {
  const text = cell(a.reason ?? 'no reason given');
  return text.length > MAX_REASON ? `${text.slice(0, MAX_REASON)}...` : text;
};
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ');

export function weekSection(r: RebuildResult, opts: { day: string; commit: string; releaseId: string; runUrl?: string; before: ReadonlySet<string> }): string {
  const fresh = r.ended.filter(a => !opts.before.has(a.slug)).map(a => a.slug);
  const shown = r.recoloured.slice(0, MAX_COLOUR_ROWS);
  return [
    `## ${opts.day}`,
    '',
    `**${resultLine(r)}**`,
    '',
    `- Built from ${opts.commit.slice(0, 9)}, compared with ${opts.releaseId}.${opts.runUrl ? ` [Run](${opts.runUrl})` : ''}`,
    `- A route's frequency, trip count or colour would change at ${count(r.figures.length, 'agency', 'agencies')}${r.figures.length ? `: ${upTo(r.figures, MAX_NAMED)}` : ''}`,
    ...(r.otherDetails.length ? [`- The other ${r.changed.length - r.figures.length} change only in stop or card details: ${upTo(r.otherDetails.map(([what, n]) => `${cell(what)} (${n})`), MAX_DETAILS)}`] : []),
    `- Route lines drawn for the first time or no longer drawn: ${r.rowsAddedOrGone}`,
    `- Ended schedules: ${r.ended.map(a => a.slug).join(', ') || 'none'}`,
    // Not "new" on the first week, when there is nothing to compare with.
    ...(opts.before.size && fresh.length ? [`- New this week: ${fresh.join(', ')}`] : []),
    ...r.refused.map(a => `- Stopped by the release gate: ${a.slug} (${reason(a)})`),
    ...r.failed.map(a => `- Failed: ${a.slug} (${reason(a)})`),
    ...(shown.length ? ['', '| Agency | Route | Colour now | Colour after |', '|---|---|---|---|', ...shown.map(d => `| ${d.slug} | ${cell(d.where)} | ${d.base} | ${d.change} |`)] : []),
    ...(r.recoloured.length > shown.length ? ['', `And ${r.recoloured.length - shown.length} more, in the run's artifact.`] : []),
    '',
  ].join('\n');
}

const HEADER = `# Weekly test rebuild

Written automatically every Wednesday (weekly-rebuild-test.yml, CIV-6047); do not edit by hand. It rebuilds every agency from main with read-only keys and compares the result with the live release. It publishes nothing. Colours are frequency tiers in minutes.
`;
const WEEKS_KEPT = 12;

/** The report with this week on top and the last WEEKS_KEPT weeks kept. A rerun on the same day replaces that day. */
export function withWeek(report: string, section: string): string {
  const day = section.split('\n', 1)[0];
  const weeks = report.split(/^(?=## )/m).filter(s => s.startsWith('## ') && s.split('\n', 1)[0] !== day);
  return [HEADER, section, ...weeks.slice(0, WEEKS_KEPT - 1).map(s => `${s.trimEnd()}\n`)].join('\n');
}
