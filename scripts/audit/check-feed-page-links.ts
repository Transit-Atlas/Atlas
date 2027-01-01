#!/usr/bin/env tsx
/**
 * CIV-8131: says when an agency's own page links a different timetable file than the one Atlas reads. Saginaw's link was an
 * old file that claimed to run to 2035, so no check of end dates could have noticed the newer one. It only flags: nothing
 * switches by itself. Run once a day by daily-feed-check.yml; the pages are in feed-page-links/pages.ts.
 *
 *   npx tsx scripts/audit/check-feed-page-links.ts [--dry-run]   (--dry-run: reads the pages and prints; touches no issue)
 *
 * It keeps one open issue in the private issues repo (oneIssue.ts), one line per link for the manager to file in Linear. A
 * link already listed adds nothing: the hidden last line of the issue is the only record of what has been flagged. Sites we can't check are listed there too, but never open an issue by themselves.
 * Env: ISSUES_TOKEN, RUN_URL. It reads and writes no storage; count-reads.mjs prints the count at the end.
 */
import '../../shared/count-reads.mjs';
import { resolve } from 'node:path';
import { agencyTodayYmd } from '../../shared/feedAvailability';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { readAgencyConfigs } from '../../pipeline/agencyConfigFiles';
import { ranDirectly } from '../lib/ranDirectly';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction } from '../ops/oneIssue';
import { checkPage, makeReader, type NewLink, type PageResult, type Unread } from './feed-page-links/check';
import { FEED_PAGES, NO_PAGE_FOUND } from './feed-page-links/pages';

export const TITLE = 'Agencies whose page links a different timetable file';

/** What the open issue already lists: "<slug> <link>" each. */
export function listedLinks(body: string | null): string[] {
  return (/<!-- feed-page-links: (.*?) -->/.exec(body ?? '')?.[1] ?? '').split(' | ').filter(Boolean);
}
const idOf = (l: NewLink) => `${l.slug} ${l.link}`.replaceAll('|', '%7C').replaceAll('>', '%3E').replaceAll('--', '%2D%2D');

/** The links to list now. An agency we couldn't read today keeps what was listed, so a bad day never closes the issue. */
export function listNow(results: readonly PageResult[], before: readonly string[]): string[] {
  const now = results.flatMap(r => r.links.map(idOf)), unread = new Set(results.flatMap(r => r.unread.map(u => u.slug)));
  return [...new Set([...now, ...before.filter(b => unread.has(b.split(' ')[0]))])].sort();
}

export function feedPageLinksBody(links: readonly NewLink[], listed: readonly string[], unread: readonly Unread[], runUrl: string): string {
  const byId = new Map(links.map(l => [idOf(l), l]));
  return [
    'Each line is an agency whose own page links a timetable file that Atlas does not read. Nothing has been switched.',
    'Before filing one in Linear, search for a past decision on that agency. If the file isn\'t wanted, add its address and the reason to `settled` in `scripts/audit/feed-page-links/pages.ts`.',
    '',
    ...listed.map(id => { const l = byId.get(id); return l ? `- **${l.slug}**: ${l.link} ${l.why}. We read ${l.ours}. Page: ${l.page}` : `- **${id.split(' ')[0]}**: ${id.split(' ')[1]} (listed earlier; not read today)`; }),
    '',
    ...(unread.length ? ['Can\'t check today:', ...unread.map(u => `- ${u.slug}: ${u.url}, ${u.why}`), ''] : []),
    `No page found that links its file, so never checked: ${NO_PAGE_FOUND.join(', ')}.`,
    '',
    `Run: ${runUrl}`,
    '',
    'This issue updates when the list changes and closes itself when it is empty.',
    `<!-- feed-page-links: ${listed.join(' | ')} -->`,
  ].join('\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  assertKnownFlags(args, { '--dry-run': 'flag' });
  const configs = new Map((readAgencyConfigs(resolve('config/agencies')) as unknown as Array<{ slug: string; feedUrl?: string; timezone?: string }>).map(a => [a.slug, a]));
  const read = makeReader(), results: PageResult[] = [];
  for (const p of FEED_PAGES) {
    const c = configs.get(p.slug);
    if (!c?.feedUrl) throw new Error(`pages.ts lists "${p.slug}", which has no feed in config/agencies`);
    results.push(await checkPage({ ...p, feedUrl: c.feedUrl }, read, agencyTodayYmd(c)));
  }
  const links = results.flatMap(r => r.links), unread = results.flatMap(r => r.unread);
  for (const n of results.flatMap(r => r.notes)) console.log(n);
  for (const u of unread) console.log(`CAN'T CHECK ${u.slug}: ${u.url}, ${u.why}`);
  for (const l of links) console.log(`DIFFERENT FILE ${l.slug}: ${l.link} ${l.why}`);
  console.log(`${FEED_PAGES.length} agencies: ${links.length} different files, ${unread.length} links or pages not checked. No page found: ${NO_PAGE_FOUND.join(', ')}.`);
  const runUrl = process.env.RUN_URL ?? 'not given';
  if (args.includes('--dry-run')) { console.log(`\n${feedPageLinksBody(links, listNow(results, []), unread, runUrl)}`); return; }
  const open = await findOpenIssueByTitle(TITLE), before = open ? listedLinks(open.body) : null, listed = listNow(results, before ?? []);
  const added = listed.filter(l => !before?.includes(l));
  await applyIssueAction(oneIssueAction(listed, before), {
    title: TITLE, open, body: feedPageLinksBody(links, listed, unread, runUrl),
    updateNote: added.length ? `New: ${added.join('; ')}. Run: ${runUrl}` : `Fewer links are listed now. Run: ${runUrl}`,
    closeNote: `No agency's page links a different file any more, or each was settled: ${runUrl}`,
  });
}

if (ranDirectly(import.meta.url)) await main();
