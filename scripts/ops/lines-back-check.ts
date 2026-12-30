#!/usr/bin/env npx tsx
/**
 * CIV-6242: whether the lines a person let the release gate drop for a holiday are back (config/lines-expected-back.json).
 * The gate carries on looking for a line it passed itself (pipeline/carriedService.ts) but not for one let through with
 * --allow, so nothing said if TTC's 938 never came back. Runs with data-landed-check.yml, after every data run and once a
 * day; keeps one issue open in Atlas-Internal while any is missing, and closes it when all are back.
 *
 *   npx tsx scripts/ops/lines-back-check.ts [--dry-run]   (--dry-run: print what it would do; post nothing)
 *
 * Env: the read-only R2 keys, ISSUES_TOKEN.
 */
import '../../shared/count-reads.mjs';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from './oneIssue.ts';

export const LINES_BACK_ISSUE_TITLE = 'Lines let through for a holiday are not back';
export const EXPECTED_BACK_FILE = resolve(import.meta.dirname, '..', '..', 'config', 'lines-expected-back.json');

export interface ExpectedBack { slug: string; lines: string[]; /** YYYY-MM-DD, first day a missing line is reported. */ from: string; /** YYYY-MM-DD, last day a new one is. */ until: string; linear: string; why: string }

export const readExpectedBack = (file: string = EXPECTED_BACK_FILE): ExpectedBack[] => (JSON.parse(readFileSync(file, 'utf8')) as { expected: ExpectedBack[] }).expected;

const markOf = (slug: string, line: string) => `${slug}:${line}`;

/** The entries to read today: those in their dates, and any with a line the open issue still names. */
export function entriesToRead(expected: readonly ExpectedBack[], today: string, reported: readonly string[]): ExpectedBack[] {
  return expected.filter(e => (today >= e.from && today <= e.until) || e.lines.some(line => reported.includes(markOf(e.slug, line))));
}

/** The lines not in the live release, as slug:line. `drawn`: each agency's lines there. After `until`, only ones already reported. */
export function linesMissing(entries: readonly ExpectedBack[], drawn: ReadonlyMap<string, ReadonlySet<string>>, today: string, reported: readonly string[]): string[] {
  return entries.flatMap(e => e.lines
    .filter(line => !drawn.get(e.slug)!.has(line) && (today <= e.until || reported.includes(markOf(e.slug, line))))
    .map(line => markOf(e.slug, line)));
}

export const linesMarker = (missing: readonly string[]): string => `<!-- lines-back-check: ${[...missing].sort().join(',')} -->`;
/** The lines an open issue names; null with none open. */
export const reportedLines = (body: string | null | undefined): string[] | null =>
  body === undefined ? null : /<!-- lines-back-check: ([^>]*) -->/.exec(body ?? '')?.[1].split(',').filter(Boolean) ?? [];

export function linesIssueBody(entries: readonly ExpectedBack[], missing: readonly string[], runUrl?: string): string {
  const rows = entries.flatMap(e => {
    const out = e.lines.filter(line => missing.includes(markOf(e.slug, line)));
    return out.length ? [`- ${e.slug}: ${out.join(', ')}, expected back from ${e.from} (${e.linear}: ${e.why})`] : [];
  });
  return `These lines were let through the release gate for a holiday or a break and are not in the live data (CIV-6242):\n\n${rows.join('\n')}\n\nCheck the agency's own schedule: a line it has ended comes off config/lines-expected-back.json; one that runs is missing from Atlas.${runUrl ? `\n\nCheck run: ${runUrl}` : ''}\n\n${linesMarker(missing)}`;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const { r2Get } = await import('../../pipeline/r2.ts');
  const { releaseBaselineReader } = await import('../../pipeline/releaseDiff.ts');
  const { pipelineRunDateYmd } = await import('../../pipeline/pipelineTimeZone.ts');
  const today = pipelineRunDateYmd().replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const open = dryRun ? null : await findOpenIssueByTitle(LINES_BACK_ISSUE_TITLE);
  const before = open ? reportedLines(open.body) : null;
  const entries = entriesToRead(readExpectedBack(), today, before ?? []);
  const readLive = releaseBaselineReader(r2Get);
  const drawn = new Map<string, ReadonlySet<string>>();
  for (const { slug } of entries) {
    const live = await readLive(slug);
    // Unread is not missing: fail, so the run shows it, rather than report or close anything.
    if (!live) throw new Error(`${slug}: its live file could not be read`);
    drawn.set(slug, new Set(Object.keys(live.lineRouteIds ?? {})));
  }
  const missing = linesMissing(entries, drawn, today, before ?? []);
  console.log(entries.length ? `Expected back and missing on ${today}: ${missing.join(', ') || 'none'}.` : `No line is due back on ${today}.`);
  const action = oneIssueAction(missing, before);
  if (dryRun) { console.log(`Would ${action === 'none' ? 'post nothing' : `${action} the issue`}.`); return; }
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  await applyIssueAction(action, {
    title: LINES_BACK_ISSUE_TITLE, body: linesIssueBody(entries, missing, runUrl), open,
    updateNote: `Now missing: ${missing.join(', ')}.`, closeNote: 'Every line is back in the live data.',
  });
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
