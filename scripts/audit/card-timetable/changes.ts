/**
 * CIV-7307: the changed lines between two builds' cards, each judged closer to the timetable, the same, further away or
 * not checked, counted by agency and by kind of words. A line that can't be judged is never counted as fine, and a run
 * that judged nothing fails. No app code here.
 */
import { compareLines, type Change, type Outcome } from './closer';
import type { AgencyTimetable, CardLine } from './judge';
import { readWords } from './words';

interface Changed { before: CardLine | null; after: CardLine | null }

const lineKey = (l: CardLine) => JSON.stringify([l.stopCard ? 'stop' : 'route', l.routeId, l.day, l.period, l.directionId, l.line, l.headsign ?? l.label, l.stopCard ? l.stop : null]);

/** A key written twice keeps both lines, in order, so a second row never hides behind the first. */
function byKey(lines: readonly CardLine[]): Map<string, CardLine> {
  const seen = new Map<string, number>();
  return new Map(lines.map(l => {
    const key = lineKey(l), n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return [`${key}#${n}`, l];
  }));
}

/** The lines whose words differ, or that only one build shows. */
export function changedLines(before: readonly CardLine[], after: readonly CardLine[]): Changed[] {
  const a = byKey(before), b = byKey(after);
  return [...new Set([...a.keys(), ...b.keys()])]
    .map(key => ({ before: a.get(key) ?? null, after: b.get(key) ?? null }))
    .filter(c => c.before?.words !== c.after?.words);
}

export function kindOfWords(words: string): string {
  const claim = readWords(words);
  if (!words) return 'nothing said';
  if (!claim) return 'words the check cannot read';
  if (claim.kind === 'every') return claim.from != null || claim.until || claim.early ? 'wait with clock times' : claim.gap != null ? 'wait with a gap' : 'wait';
  if (claim.kind === 'trips') return claim.count != null ? 'trip count' : 'clock times only';
  return { irregular: 'irregular', noTrips: 'no trips', noFigure: 'no figure' }[claim.kind];
}

type Counts = Record<Change, number>;
const none = (): Counts => ({ closer: 0, same: 0, further: 0, notChecked: 0 });
interface FurtherLine { agency: string; where: string; before: string; after: string; note: string }
export interface Changes {
  total: Counts;
  byAgency: Record<string, Counts>;
  /** By the kind of the new words, or of the old ones for a line now gone. */
  byKind: Record<string, Counts>;
  reasons: Record<string, number>;
  further: FurtherLine[];
}
export const emptyChanges = (): Changes => ({ total: none(), byAgency: {}, byKind: {}, reasons: {}, further: [] });

function addChange(report: Changes, agency: string, c: Changed, result: Outcome): void {
  const line = (c.after ?? c.before)!;
  for (const counts of [report.total, report.byAgency[agency] ??= none(), report.byKind[kindOfWords(line.words)] ??= none()]) counts[result.change]++;
  if (result.change === 'notChecked') report.reasons[result.note] = (report.reasons[result.note] ?? 0) + 1;
  if (result.change === 'further') {
    const where = [line.stopCard ? `stop ${line.stop} card` : 'route card', `route ${line.route}`, line.day, line.period, line.label].filter(Boolean).join(', ');
    report.further.push({ agency, where, before: c.before?.words ?? '(no line)', after: c.after?.words ?? '(no line)', note: result.note });
  }
}

export function judgeChanges(report: Changes, agency: string, t: AgencyTimetable, changed: readonly Changed[]): void {
  for (const c of changed) addChange(report, agency, c, compareLines(t, c.before, c.after));
}

/** Lines of an agency whose timetable couldn't be read, or that the build rewrites. */
export function notChecked(report: Changes, agency: string, changed: readonly Changed[], reason: string): void {
  for (const c of changed) addChange(report, agency, c, { change: 'notChecked', note: reason });
}

/** Why the run proves nothing, or null. */
export function judgedNothing(report: Changes): string | null {
  const { closer, same, further, notChecked: skipped } = report.total;
  if (closer + same + further) return null;
  return skipped ? `Nothing was judged: all ${skipped} changed lines went unchecked.` : 'Nothing was judged: no changed line was found.';
}

const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ');
const table = (title: string, rows: Record<string, Counts>) => `\n| ${title} | Closer | Same | Further | Not checked |\n| -- | -- | -- | -- | -- |\n`
  + Object.entries(rows).sort(([a], [b]) => a.localeCompare(b)).map(([name, c]) => `| ${cell(name)} | ${c.closer} | ${c.same} | ${c.further} | ${c.notChecked} |`).join('\n') + '\n';

/** Counts only, fit for a public log. */
export function changesSummary(r: Changes): string {
  const { closer, same, further, notChecked: skipped } = r.total;
  const nothing = judgedNothing(r);
  return `## Changed card lines against the timetable\n\n${closer} closer, ${same} the same, ${further} further, ${skipped} not checked.${nothing ? `\n\n**${nothing}**` : ''}\n`;
}

/** The whole report: names agencies and routes, so it stays in the run's files. */
export function changesText(r: Changes): string {
  const reasons = Object.entries(r.reasons).sort((a, b) => b[1] - a[1]).map(([reason, n]) => `| ${cell(reason)} | ${n} |`);
  return changesSummary(r) + table('Agency', r.byAgency) + table('Kind of words', r.byKind)
    + (reasons.length ? `\n| Not checked: why | Lines |\n| -- | -- |\n${reasons.join('\n')}\n` : '')
    + (r.further.length ? `\n## Further from the timetable\n\n| Agency | Line | Old words | New words | Why |\n| -- | -- | -- | -- | -- |\n${r.further.map(f => `| ${[f.agency, f.where, f.before, f.after, f.note].map(cell).join(' | ')} |`).join('\n')}\n` : '');
}
