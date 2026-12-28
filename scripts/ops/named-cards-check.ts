#!/usr/bin/env npx tsx
/**
 * CIV-7589: whether every route card named by hand (scripts/audit/namedCardRows.ts) still matches a card in the live release. When an agency renames a
 * destination or changes a route's ID, the card goes back to the wrong words and nothing said so. Runs with data-landed-check.yml, after every data run
 * and once a day, so it never holds back a refresh; keeps one issue open in Atlas-Internal while any name matches nothing, and closes it when all do.
 *
 *   npx tsx scripts/ops/named-cards-check.ts [--dry-run]   (--dry-run: print what it would do; post nothing)
 *
 * Env: the read-only R2 keys, ISSUES_TOKEN.
 */
import '../../shared/count-reads.mjs';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { checkNamedCards, lastRead, lastReadLines, NAMED_LISTS, type NamedCardsResult, type NamedList } from '../audit/namedCardRows';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction, type OpenIssue } from './oneIssue.ts';

export const NAMED_CARDS_ISSUE_TITLE = 'Route cards kept by name no longer match the live data';

/** The hidden line that says which names the issue lists. Encoded: a route id can hold a comma or an arrow. */
export const namesMarker = (names: readonly string[]): string => `<!-- named-cards-check: ${[...names].sort().map(encodeURIComponent).join(',')} -->`;
/** The names an open issue lists; null with none open. */
export const reportedNames = (body: string | null | undefined): string[] | null =>
  body === undefined ? null : /<!-- named-cards-check: ([^>]*) -->/.exec(body ?? '')?.[1].trim().split(',').filter(Boolean).map(decodeURIComponent) ?? [];

export function namedCardsIssueBody(stale: NamedCardsResult['stale'], releaseId: string, runUrl?: string): string {
  const rows = stale.map(({ name, list }) => `- \`${name}\` (${list}, last read against a timetable ${lastRead(name, list) ?? 'on no recorded day'})`);
  return `These route cards are kept as they are by name, and the name matches nothing in ${releaseId} (CIV-7589). Each card is back to the words it was named to avoid.\n\n${rows.join('\n')}\n\n`
    + `For each: find the card\'s new route ID, destination or direction, read it against the timetable, then change the name or take it off its list (and off scripts/audit/codeExceptions.ts).\n\n`
    + `${lastReadLines().join('\n')}\n\n${runUrl ? `Check run: ${runUrl}\n\n` : ''}${namesMarker(stale.map(s => s.name))}`;
}

export interface CheckDeps {
  read: (key: string) => Promise<string | null>;
  findIssue: () => Promise<OpenIssue | null>;
  apply: typeof applyIssueAction;
  runUrl?: string;
  lists?: readonly NamedList[];
}

/** Runs the check on the live release and keeps the one issue. Throws where a file can\'t be read, so the run shows it; nothing is posted or closed then. */
export async function runNamedCardsCheck({ read, findIssue, apply, runUrl, lists = NAMED_LISTS }: CheckDeps): Promise<string> {
  const text = await read('atlas/release.json');
  if (!text) throw new Error('atlas/release.json could not be read');
  const pointer = JSON.parse(text) as AgencyFilePointer & { releaseId: string };
  const { checked, stale, offThatDay, unread } = await checkNamedCards(async agency => {
    const file = await read(agencyFileKey(pointer, agency));
    if (!file) throw new Error('no file in the live release');
    return file;
  }, lists);
  if (unread.length) throw new Error(`could not read ${unread.join('; ')}`);
  const open = await findIssue(), names = stale.map(s => s.name), action = oneIssueAction(names, open ? reportedNames(open.body) : null);
  await apply(action, {
    title: NAMED_CARDS_ISSUE_TITLE, body: namedCardsIssueBody(stale, pointer.releaseId, runUrl), open,
    updateNote: `Now matching nothing: ${names.map(n => `\`${n}\``).join(', ')}.`, closeNote: 'Every name matches a card in the live data.',
  });
  return `${pointer.releaseId}: ${checked} names checked, ${stale.length} match nothing${names.length ? ` (${names.join('; ')})` : ''}, ${offThatDay.length} not running that day. Issue: ${action}.`;
}

async function main(): Promise<void> {
  const { r2Get } = await import('../../pipeline/r2.ts');
  const dryRun = process.argv.includes('--dry-run');
  console.log(await runNamedCardsCheck({
    read: r2Get, findIssue: () => (dryRun ? Promise.resolve(null) : findOpenIssueByTitle(NAMED_CARDS_ISSUE_TITLE)),
    apply: dryRun ? async (action, { body }) => { console.log(action === 'none' ? 'Would post nothing.' : `Would ${action} the issue:\n${body}`); } : applyIssueAction,
    runUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined,
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
