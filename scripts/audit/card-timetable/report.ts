/** CIV-7187: the check's counts and its full list. */
import type { CardLine, Verdict } from './judge';

export type Row = CardLine & { agency: string; cause: string; found: string };
export interface Report {
  releaseId: string;
  generatedAt: string;
  agenciesChecked: number;
  agenciesSkipped: Record<string, number>;
  agrees: number;
  disagrees: number;
  notChecked: number;
  causes: Record<string, number>;
  reasons: Record<string, number>;
  /** Every line that disagrees. */
  rows: Row[];
  /** Each agency's lines: agreeing, disagreeing, not checked. */
  byAgency: Record<string, [number, number, number]>;
  errors: { agency: string; message: string }[];
}

export const emptyReport = (releaseId: string, generatedAt: string): Report =>
  ({ releaseId, generatedAt, agenciesChecked: 0, agenciesSkipped: {}, agrees: 0, disagrees: 0, notChecked: 0, causes: {}, reasons: {}, rows: [], byAgency: {}, errors: [] });

const count = (into: Record<string, number>, key: string, n = 1) => { into[key] = (into[key] ?? 0) + n; };

export function addLine(report: Report, agency: string, line: CardLine, verdict: Verdict): void {
  const tally = report.byAgency[agency] ??= [0, 0, 0];
  tally[verdict.verdict === 'agrees' ? 0 : verdict.verdict === 'disagrees' ? 1 : 2]++;
  if (verdict.verdict === 'agrees') report.agrees++;
  else if (verdict.verdict === 'notChecked') { report.notChecked++; count(report.reasons, verdict.reason); }
  else {
    report.disagrees++;
    count(report.causes, verdict.cause);
    report.rows.push({ ...line, agency, cause: verdict.cause, found: verdict.found });
  }
}

export function mergeReports(parts: readonly Report[]): Report {
  if (new Set(parts.map(p => p.releaseId)).size > 1) throw new Error('The parts read different releases: run the check again.');
  const all = emptyReport(parts[0].releaseId, parts[0].generatedAt);
  for (const p of parts) {
    for (const k of ['agenciesChecked', 'agrees', 'disagrees', 'notChecked'] as const) all[k] += p[k];
    for (const k of ['causes', 'reasons', 'agenciesSkipped'] as const) for (const [name, n] of Object.entries(p[k])) count(all[k], name, n);
    Object.assign(all.byAgency, p.byAgency);
    all.rows.push(...p.rows);
    all.errors.push(...p.errors);
  }
  return all;
}

const table = (title: string, counts: Record<string, number>) => Object.keys(counts).length
  ? `\n| ${title} | Lines |\n| -- | -- |\n${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `| ${k} | ${n} |`).join('\n')}\n`
  : '';

/** Counts only: this goes to public logs. */
export function summaryText(r: Report): string {
  const judged = r.agrees + r.disagrees;
  const share = judged ? ((100 * r.disagrees) / judged).toFixed(1) : '0';
  return `## Route cards against the timetable (${r.releaseId})\n\n**${r.disagrees} lines disagree** of ${judged} judged (${share}%). ${r.notChecked} not checked. ${r.agenciesChecked} agencies read, ${r.errors.length} failed.\n`
    + table('Disagrees: likely cause', r.causes) + table('Not checked: why', r.reasons) + table('Agencies skipped', r.agenciesSkipped);
}

const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(r: Report): string {
  const columns = ['agency', 'route', 'routeId', 'day', 'period', 'directionId', 'line', 'label', 'words', 'stop', 'found', 'cause'] as const;
  return [columns.join(','), ...r.rows.map(row => columns.map(c => cell(row[c])).join(',')), ''].join('\n');
}
