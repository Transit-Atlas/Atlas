#!/usr/bin/env npx tsx
/**
 * CIV-5221: the agencies whose paused lines resume service today (or in the last RESUME_RERUN_DAYS days, when a run
 * was put off), from each agency's nextResumeDate, which every refresh records from the feed's own calendar. The daily
 * feed check refreshes them, so NC State Wolfline goes back to its term schedule on Jan 11 with no one remembering.
 * Read-only: it reads the agency index (and the open refresh pull request's, whose dates are newer) and prints the slugs.
 *
 *   npx tsx scripts/audit/check-resuming-agencies.ts [--index public/data/index.json] [--pending-index <file>] [--today YYYYMMDD] [--github-output <file>]
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { agenciesToRerunForResume } from '../../pipeline/resumeRerun';
import { pipelineRunDateYmd } from '../../pipeline/pipelineTimeZone';

type Entry = { slug: string; nextResumeDate?: string | null; lastRefreshedAt?: string | null };

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const readAgencies = (path: string): Entry[] => (JSON.parse(readFileSync(path, 'utf8')) as { agencies: Entry[] }).agencies;

/** The open refresh pull request's entries replace main's: they carry the newer refresh dates. */
export function withPending(agencies: Entry[], pending: Entry[] | undefined): Entry[] {
  if (!pending) return agencies;
  const bySlug = new Map(pending.map(a => [a.slug, a]));
  return agencies.map(a => bySlug.get(a.slug) ?? a);
}

function main() {
  const pendingPath = arg('pending-index');
  const agencies = withPending(readAgencies(arg('index') ?? 'public/data/index.json'), pendingPath && existsSync(pendingPath) ? readAgencies(pendingPath) : undefined);
  const today = arg('today') ?? pipelineRunDateYmd();
  const due = agenciesToRerunForResume(agencies, today);
  for (const d of due) console.error(`  RESUME  ${d.slug.padEnd(22)} paused lines run again from ${d.resumeDate}`);
  const slugs = due.map(d => d.slug).sort();
  console.error(slugs.length ? `Resuming today (${today}): ${slugs.join(' ')}` : `No paused lines resume today (${today})`);
  console.log(slugs.join(' '));
  const out = arg('github-output');
  if (out) appendFileSync(out, `slugs=${slugs.join(' ')}\n`);
}

if (process.argv[1]?.endsWith('check-resuming-agencies.ts')) main();
