/**
 * CIV-5841 (Ryan, 2026-12-14, picked "Yes to 3": an automatic check against past decisions before any question reaches
 * him). Two near-repeats had reached him though already settled: CIV-4977 (the MCP page's name) and CIV-5239 (buses
 * needed at recorded running times). For an item about to go to Ryan, this runs find-rule on the item's title, each of
 * its options and its linked items' titles, and keeps the strongest settled sources: DECISIONS entries and topic rules,
 * Ryan's recorded answers in Linear comments, and Strategy verdicts under his "Strategy and Product decide" pick.
 * Pure helpers; the Linear reads and printing are in decision-check.ts.
 */
import { type Chunk, type Hit, hitLine, search } from './findRule';

export interface CheckItem {
  identifier: string;
  title: string;
  description: string;
  /** Titles of the items it links to (related, blocked by, duplicate of, parent). */
  linkedTitles: string[];
}

/** Settled sources only: a past decision, a topic rule or Ryan's recorded answer. Docs, titles and notes don't settle. */
export const SETTLED_KINDS = new Set<Chunk['kind']>(['rules', 'decisions', 'linear']);

/** Option lines in a description: "1) …", "1. …", "- Option 2: …", "**1** …", and quoted picks. */
const OPTION_RE = /^\s*(?:[-*]\s*)?(?:\*\*)?(?:\(?\d\)|\d[.)]|Option \d+[:.)]?)(?:\*\*)?\s+(.{8,})$/i;

/** The questions to search: the title (without its CIV lead or a "Decide:" kind of prefix), each option, each linked title. */
export function checkQueries(item: CheckItem): string[] {
  const clean = (s: string) => s.replace(/^(?:CIV-\d+:\s*)?(?:(?:Decide|Decision|Question|Ask Ryan|For Ryan)[:\s-]+)?/i, '').replace(/[*_`#>]/g, '').trim();
  const options = item.description.split('\n').map(l => l.match(OPTION_RE)?.[1]).filter((o): o is string => !!o).map(o => clean(o).slice(0, 160));
  return [...new Set([clean(item.title), ...options, ...item.linkedTitles.map(clean)].filter(q => q.length >= 8))];
}

/** Every query's settled hits, one per place (its best score), strongest first (an earlier answer on this same item counts too). */
export function settledHits(chunks: readonly Chunk[], item: CheckItem, limit = 6): Hit[] {
  const best = new Map<string, Hit>();
  for (const q of checkQueries(item)) {
    for (const h of search(chunks, q, 20)) {
      if (!SETTLED_KINDS.has(h.kind)) continue;
      const key = `${h.file}:${h.line}`;
      if ((best.get(key)?.score ?? -1) < h.score) best.set(key, h);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** One hit for the comment: the file's name and line (not its full path), the Linear item an answer is on, its words. */
export function hitText(h: Hit): string {
  const where = `${h.file.split('/').pop()}:${h.line}`;
  const item = h.kind === 'linear' ? h.text.match(/^-?\s*(CIV-\d+)/)?.[1] : undefined;
  const words = hitLine({ ...h, file: '', line: 0 }, 220).replace(/^\s*\[\w+\]\s*/, '');
  return `${item ? `${item} ` : ''}${where} [${h.kind}]: ${words}`;
}

/** The comment Questions posts on the item before asking: the matches, or that none was found. */
export function checkComment(item: CheckItem, hits: Hit[]): string {
  const head = `${POSTED_MARK} for ${item.identifier}: read these before asking Ryan.`;
  if (!hits.length) return `${head}\n\nNo settled rule, decision or recorded answer matches. Searched: ${checkQueries(item).map(q => `"${q}"`).join(', ')}.`;
  return `${head}\n\n${hits.map(h => `- ${hitText(h)}`).join('\n')}\n\nIf one settles it, follow it and don't ask; if one is superseded or only close, say so when asking.`;
}

/** CIV-5841: the line every posted check starts with, so the hourly job posts once per item. */
export const POSTED_MARK = '**Past-decision check (CIV-5841, find-rule)**';

/** CIV-5841: the cloud job reads only Atlas-Internal and Linear; it says so, as the Mac's run also reads the agent notes. */
export const CLOUD_NOTE = '_Posted by the hourly cloud check: it reads DECISIONS, the topic rules, studies and Ryan\'s recorded Linear answers, not the agent notes on the Mac (run `npm run -s decision-check -- <id>` there for those)._';

/** Whether an item already carries a posted check (one of its comment bodies starts with the mark). */
export function alreadyChecked(commentBodies: readonly string[]): boolean {
  return commentBodies.some(b => b.trimStart().startsWith(POSTED_MARK));
}
