/**
 * CIV-3979 (Ryan picked "1" on CIV-3975): after a refresh's release gate, one GitHub issue per agency held for the
 * publisher (a lost line whose calendar contradicts its own name; live data stays). The Civic Minds Linear sync imports
 * each new issue, and the manager's check-in sets Lead Instinct on it, so the email goes out with no chat approving the
 * hold. Rechecked on every refresh: an open issue whose agency was gated again without a publisher hold is closed.
 *
 *   npx tsx scripts/ops/publisher-email-issues.ts <tmp/release-diff/<run>.json> [--dry-run]
 *
 * Needs GITHUB_TOKEN and GITHUB_REPOSITORY (set in Actions). --dry-run prints what it would do.
 */
import '../../shared/count-reads.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { agencySort, type GateFlag, type GateReport } from '../../pipeline/releaseDiff.js';
import { isEntryPoint } from '../../pipeline/historyPublishLib.js';
import { githubRepoFetch } from '../agents/lib/github.js';

export const PUBLISHER_EMAIL_LABEL = 'publisher-email';
const marker = (slug: string) => `<!-- publisher-email:${slug} -->`;
const MARKER = /<!-- publisher-email:([a-z0-9-]+) -->/;

export interface OpenIssue { number: number; body: string | null }
export interface PublisherHold { slug: string; name: string; flags: GateFlag[] }
export type IssueAction =
  | { kind: 'open'; slug: string; title: string; body: string }
  | { kind: 'close'; slug: string; number: number; comment: string };

/** Agencies the report holds for the publisher, every red flag of theirs being a publisher hold. */
export function publisherHolds(report: Pick<GateReport, 'flags'>, nameOf: (slug: string) => string): PublisherHold[] {
  const slugs = [...new Set(report.flags.filter(f => f.level === 'red' && !f.allowed).map(f => f.slug))].sort();
  return slugs.filter(slug => agencySort(report.flags, slug) === 'publisher')
    .map(slug => ({ slug, name: nameOf(slug), flags: report.flags.filter(f => f.slug === slug && f.level === 'red') }));
}

/** The issue for one publisher hold: title, the email draft, who it goes to, and the gate's proof. */
export function issueFor(hold: PublisherHold, runUrl?: string): { title: string; body: string } {
  const lineLost = hold.flags.find(f => f.flag === 'line-lost') ?? hold.flags[0];
  const proof = (lineLost.cause ?? '').replace(/^broken feed:\s*/, '');
  const contact = hold.flags.find(f => f.contact)?.contact;
  const body = [
    marker(hold.slug),
    `Atlas held ${hold.name}'s new GTFS feed (\`${hold.slug}\`): a route's calendar ends before the date its own name gives, with nothing replacing it, so the route would vanish from the map. The live data stays until a fixed feed lands; this issue closes by itself then.`,
    '',
    `**To:** ${contact ?? 'no contact in the feed\'s feed_info.txt; find the GTFS contact on the agency\'s site'}`,
    '',
    '**Draft:**',
    '',
    `> Hello, I run Atlas (transitatlas.fyi), which maps transit frequency from published GTFS. In your latest GTFS feed, ${proof}. Riders would see the route disappear after that date. Could you check whether the calendar's end date is right, and publish a corrected feed if not? Thank you.`,
    '',
    '**Proof (release gate):**',
    '',
    ...hold.flags.map(f => `- ${f.flag}: ${f.message}`),
    ...(runUrl ? ['', `Run: ${runUrl}`] : []),
  ].join('\n');
  return { title: `Email ${hold.name}: a route's calendar ends before its own name says`, body };
}

/** What to do: open an issue for each new publisher hold; close an open one whose agency was gated again and isn't held. */
export function issueActions(report: Pick<GateReport, 'checked' | 'flags'>, open: readonly OpenIssue[], nameOf: (slug: string) => string, runUrl?: string): IssueAction[] {
  const holds = publisherHolds(report, nameOf);
  const openBySlug = new Map(open.flatMap(i => { const m = MARKER.exec(i.body ?? ''); return m ? [[m[1], i] as const] : []; }));
  const held = new Set(holds.map(h => h.slug));
  const checked = new Set(report.checked);
  const actions: IssueAction[] = [];
  for (const hold of holds) if (!openBySlug.has(hold.slug)) actions.push({ kind: 'open', slug: hold.slug, ...issueFor(hold, runUrl) });
  for (const [slug, issue] of openBySlug) {
    if (checked.has(slug) && !held.has(slug)) {
      actions.push({ kind: 'close', slug, number: issue.number, comment: `The latest refresh no longer holds ${slug} for the publisher (a fixed feed, or the line is back).${runUrl ? ` Run: ${runUrl}` : ''}` });
    }
  }
  return actions;
}

function agencyName(slug: string): string {
  const path = resolve(`config/agencies/${slug}.json`);
  if (!existsSync(path)) return slug;
  const c = JSON.parse(readFileSync(path, 'utf8')) as { officialName?: string; name?: string };
  return c.officialName ?? c.name ?? slug;
}

async function main(): Promise<void> {
  const file = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!file) throw new Error('usage: publisher-email-issues.ts <release-diff report .json> [--dry-run]');
  const dryRun = process.argv.includes('--dry-run');
  const report = JSON.parse(readFileSync(file, 'utf8')) as GateReport;
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const open = dryRun && !process.env.GITHUB_TOKEN ? [] : (await (await githubRepoFetch(`/issues?state=open&labels=${PUBLISHER_EMAIL_LABEL}&per_page=100`)).json()) as OpenIssue[];
  const actions = issueActions(report, open, agencyName, runUrl);
  if (!actions.length) { console.log('No publisher hold to open or close.'); return; }
  for (const a of actions) {
    if (dryRun) { console.log(a.kind === 'open' ? `Would open "${a.title}"\n${a.body}\n` : `Would close #${a.number} (${a.slug})`); continue; }
    if (a.kind === 'open') {
      const created = (await (await githubRepoFetch('/issues', { method: 'POST', body: JSON.stringify({ title: a.title, body: a.body, labels: [PUBLISHER_EMAIL_LABEL] }) })).json()) as { number: number };
      console.log(`Opened #${created.number}: ${a.title}`);
    } else {
      await githubRepoFetch(`/issues/${a.number}/comments`, { method: 'POST', body: JSON.stringify({ body: a.comment }) });
      await githubRepoFetch(`/issues/${a.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
      console.log(`Closed #${a.number} (${a.slug}).`);
    }
  }
}

if (isEntryPoint(import.meta.url)) main().catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });
