/**
 * CIV-7321: one issue per agency and agency id a refresh found left out of a config, or not named in it. A later run comments
 * on the same issue, reopening it if closed. The id's route count goes on the agency's config only once its issue exists, so
 * a report that fails is made again at the next refresh, and one failed call never stops the others.
 *
 *   npx tsx scripts/ops/agency-id-issues.ts               needs ISSUES_TOKEN, as in refresh-feeds.yml
 *   npx tsx scripts/ops/agency-id-issues.ts --keep-only   a no-write run: only keeps the counts, in this checkout
 */
import '../../shared/count-reads.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { AGENCY_ID_NOTES_FILE, agencyIdIssueTitle, agencyIdLine, type AgencyIdNote } from '../../pipeline/leftOutAgencyIds.js';
import { isEntryPoint } from '../../pipeline/historyPublishLib.js';
import { githubRepoFetch } from '../agents/lib/github.js';

const LABEL = 'data-quality', PAGE = 100;
interface Issue { number: number; title: string; state: string; pull_request?: unknown }
type Fetch = (path: string, init?: { method?: string; body?: string }) => Promise<{ json(): Promise<unknown> }>;

/** Every issue with the label, open and closed, oldest first. Throws when a page can't be read, so nothing is filed twice. */
async function labelledIssues(fetchRepo: Fetch): Promise<Issue[]> {
  const all: Issue[] = [];
  for (let page = 1; ; page++) {
    const rows = await (await fetchRepo(`/issues?labels=${LABEL}&state=all&sort=created&direction=asc&per_page=${PAGE}&page=${page}`)).json() as Issue[];
    if (!Array.isArray(rows)) throw new Error('the list of issues could not be read');
    all.push(...rows.filter(i => !i.pull_request));
    if (rows.length < PAGE) return all;
  }
}

/** Keeps the reported count on the agency's config, so the same change isn't news again. */
export function keepCount(note: AgencyIdNote, dir = 'config/agencies'): void {
  const path = `${dir}/${note.slug}.json`;
  const config = JSON.parse(readFileSync(path, 'utf8')) as { otherAgencyIdRoutes?: Record<string, number> };
  config.otherAgencyIdRoutes = { ...config.otherAgencyIdRoutes, [note.id]: note.routes };
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
}

/** Files or updates each note's issue, then keeps its count. Returns the notes that failed. */
export async function reportAgencyIds(notes: readonly AgencyIdNote[], fetchRepo: Fetch, keep: (note: AgencyIdNote) => void): Promise<AgencyIdNote[]> {
  if (!notes.length) return [];
  const issues = await labelledIssues(fetchRepo);
  const failed: AgencyIdNote[] = [];
  for (const note of notes) {
    const title = agencyIdIssueTitle(note);
    const body = `${agencyIdLine(note)}. Nothing was held or added. Check whether it is the agency's own service.`;
    try {
      const had = issues.find(i => i.title === title);
      if (!had) await fetchRepo('/issues', { method: 'POST', body: JSON.stringify({ title, body, labels: [LABEL] }) });
      else {
        if (had.state === 'closed') await fetchRepo(`/issues/${had.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'open' }) });
        await fetchRepo(`/issues/${had.number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
      }
      keep(note);
    } catch (e) {
      failed.push(note);
      console.error(`${agencyIdLine(note)}: not reported (${e instanceof Error ? e.message : e}); the next refresh tries again.`);
    }
  }
  return failed;
}

async function main(): Promise<void> {
  if (!existsSync(AGENCY_ID_NOTES_FILE)) { console.log('No agency id is new or gained routes.'); return; }
  const notes = JSON.parse(readFileSync(AGENCY_ID_NOTES_FILE, 'utf8')) as AgencyIdNote[];
  if (process.argv.includes('--keep-only')) { for (const note of notes) keepCount(note); return; }
  const failed = await reportAgencyIds(notes, githubRepoFetch as Fetch, keepCount);
  console.log(`${notes.length - failed.length} of ${notes.length} agency ids reported.`);
  if (failed.length) process.exitCode = 1;
}

if (isEntryPoint(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
