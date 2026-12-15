/**
 * CIV-5123 (Ryan picked a new Research page under /internal; "ideally minimal work to make them"): every study and dataset,
 * read from the index that already lists them, never a hand-typed copy, so a new study shows up once it is indexed:
 * Atlas-Editorial `research/INDEX.md` (stories' research, studies and datasets, the fare databases included).
 * CIV-5232 (Ryan: "i meant just editorial and like data research not internal"): Atlas-Internal's test write-ups (pipeline
 * studies, decision reads, MCP rounds) are not listed. The dev server reads the checkout (local-api/researchIndex.ts) and serves the rows at RESEARCH_INDEX_DEV_URL; the
 * page is local only, like the rest of /internal. This file holds the parsing and the page's words.
 */
import { LOADING_LABEL } from './noticeCopy/emptyStates';
import type { StoryStage } from './researchStories';

/** The dev server's address for the rows (vite.config.ts; never served by a build). */
export const RESEARCH_INDEX_DEV_URL = '/dev-research-index.json';

/** Where the index's links open: the private repo on GitHub (Ryan is signed in; the checkout is only on the Mac). */
export const EDITORIAL_RESEARCH_BASE = 'https://github.com/Civic-Minds/Atlas-Editorial/blob/main/research/';

export type ResearchSource = 'editorial';

export interface ResearchRow {
  source: ResearchSource;
  /** YYYY-MM-DD, or YYYY-MM when the index gives only a month; null when it gives none. */
  date: string | null;
  title: string;
  /** The write-up's address on GitHub. */
  href: string;
  /** Its index's own path for the write-up (relative to the index), so the dev server can read its Status line. */
  path: string;
  /** The section the index lists it under. */
  kind: string;
  /** CIV-5233: what it is, from the title's note in the index ("Story", "Dataset", "Story and dataset"), when it has one. */
  form?: string;
  /** The write-up's own Status line, when it has one (filled in by the dev server). */
  status: string | null;
  /** What it found: the line after the link. */
  summary: string;
}

export interface ResearchIndexResponse {
  rows: ResearchRow[];
  /** The index the dev server couldn't read (its checkout is missing), named by source. */
  missing: ResearchSource[];
}

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/;
const DATE = /\b(\d{4}-\d{2}(?:-\d{2})?)\b/;

/** A link in an index, resolved against that index's GitHub folder (folders open as a tree). */
function githubHref(base: string, path: string): string {
  if (/^[a-z]+:/i.test(path)) return path;
  const url = new URL(path, base).href;
  return path.endsWith('/') ? url.replace('/blob/', '/tree/') : url;
}

/** Strips markdown links and emphasis to plain text. */
const plain = (md: string) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();

/**
 * Atlas-Editorial research/INDEX.md: each top-level bullet under a `##` section. A `- [Title](path): line` bullet is one
 * study; a `- **Story (CIV-…)**` bullet is one story's research, opening its first link (its own or its first sub-bullet's).
 * The date is the one the line closes with in brackets ("… (2026-10-23)"), else the one in its path, else the line's last.
 */
export function parseEditorialIndex(md: string): ResearchRow[] {
  const rows: ResearchRow[] = [];
  let section = '';
  let open: ResearchRow | null = null;
  for (const line of md.split('\n')) {
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) { section = heading[1].trim(); open = null; continue; }
    if (!section) continue;
    if (/^\s{2,}-\s/.test(line)) {
      // A sub-bullet: gives a story group its first link when its own line had none.
      const link = LINK.exec(line);
      if (open && !open.href && link) { open.href = githubHref(EDITORIAL_RESEARCH_BASE, link[2]); open.path = link[2]; open.date ??= DATE.exec(link[2])?.[1] ?? null; }
      continue;
    }
    const bullet = /^-\s+(.+)$/.exec(line);
    if (!bullet) { open = null; continue; }
    const body = bullet[1];
    const study = /^\[([^\]]+)\]\(([^)\s]+)\)(?::\s*(.*))?$/.exec(body);
    const group = /^\*\*([^*]+)\*\*:?\s*(.*)$/.exec(body);
    const title = study ? study[1] : group ? group[1] : plain(LINK.exec(body)?.[1] ?? body);
    const link = study ? [study[0], study[1], study[2]] : LINK.exec(body);
    const rest = study ? study[3] ?? '' : group ? group[2] : body;
    const path = link?.[2] ?? '';
    const closing = /\((?:[^()]*\D)?(\d{4}-\d{2}-\d{2})\)\.?\s*$/.exec(rest)?.[1];
    const date = closing ?? DATE.exec(path)?.[1] ?? [...rest.matchAll(new RegExp(DATE, 'g'))].at(-1)?.[1] ?? null;
    const { title: shown, form } = titleNote(plain(title));
    const row: ResearchRow = {
      source: 'editorial', date, title: shown,
      href: path ? githubHref(EDITORIAL_RESEARCH_BASE, path) : '', path, kind: section, status: null, summary: plain(rest),
      ...(form ? { form } : {}),
    };
    rows.push(row);
    open = row;
  }
  return rows.filter(r => r.href);
}

/**
 * CIV-5233 (Questions: plain titles, each tile its kind): the index's note after a title, "(story, CIV-1550)" or "(story and
 * dataset)", comes off the title and gives the row its form. A bracket that isn't such a note stays in the title.
 */
export function titleNote(title: string): { title: string; form?: string } {
  const m = /^(.*\S)\s*\(((?:story|dataset)(?: and (?:story|dataset))?)\b[^()]*\)$/i.exec(title);
  if (!m) return { title };
  const form = m[2].toLowerCase();
  return { title: m[1], form: form[0].toUpperCase() + form.slice(1) };
}

/** A write-up's `**Status:**` (or `Status:`) line, up to its first bracket or sentence end; null when it has none. */
export function statusLine(md: string): string | null {
  const m = /^(?:\*\*Status:\*\*|Status:)\s*(.+)$/im.exec(md);
  if (!m) return null;
  const text = plain(m[1]).split(/\s\(|\.\s/)[0].replace(/\.$/, '').trim();
  return text || null;
}

/** Newest first; undated rows last. */
export const newestFirst = (rows: readonly ResearchRow[]): ResearchRow[] =>
  [...rows].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

/**
 * CIV-5233 (Ryan: "how is trimet and kcm history archives (civ 1485) a public story or public facing database"): the page
 * lists only the Editorial index's "Public stories and datasets" section (Editorial 94196c5); every other section stays
 * in the index only.
 */
export const PUBLIC_RESEARCH_SECTION = 'Public stories and datasets';
export const publicResearch = <R extends { kind: string }>(rows: readonly R[]): R[] => rows.filter(r => r.kind === PUBLIC_RESEARCH_SECTION);

/**
 * CIV-5749: a row whose story has a page on the site (a draft on the dev server, or published) opens that page; the rest
 * keep their write-up on GitHub. Stories name their index entry (EditorialDraft.research), so the index holds no site paths.
 */
export function storyLinks<R extends { title: string; href: string }>(rows: readonly R[], stories: readonly { href: string; research?: string; stage?: StoryStage }[]): (R & { story: boolean; stage?: StoryStage })[] {
  const byTitle = new Map(stories.filter(s => s.research).map(s => [s.research!.toLowerCase(), s]));
  return rows.map(r => {
    const story = byTitle.get(r.title.toLowerCase());
    // CIV-5769: a row whose story has a page carries that story's stage (a draft's own, Published for a published story).
    return story ? { ...r, href: story.href, story: true, ...(story.stage ? { stage: story.stage } : {}) } : { ...r, story: false };
  });
}

/** CIV-5769 (Ryan: "should we have a status of each story that I can filter by"): the stage filter's "every stage" choice. */
export const RESEARCH_ALL_STAGES = 'all';
export type ResearchStageFilter = StoryStage | typeof RESEARCH_ALL_STAGES;
/** The rows the stage filter keeps: every row for "every stage", else the rows whose story is at that stage. */
export const matchesStage = (row: { stage?: StoryStage }, filter: ResearchStageFilter): boolean => filter === RESEARCH_ALL_STAGES || row.stage === filter;

export const INTERNAL_RESEARCH_COPY = {
  title: 'Research',
  card: 'Atlas’s public stories and datasets, each with its research.',
  lead: 'Atlas’s public stories and datasets, newest first, from the Atlas-Editorial index.',
  /** Each tile's link (CIV-5233). */
  open: 'Read the write-up',
  /** CIV-5749: a tile whose story has a page here opens it. */
  openStory: 'Read the story',
  /** CIV-5769: the stage filter's every-stage choice, and its line when no story is at the stage picked. */
  allStages: 'Every stage',
  noneAtStage: (stage: string) => `No story is at ${stage} now.`,
  sources: { editorial: 'Atlas-Editorial' } satisfies Record<ResearchSource, string>,
  missing: (names: string) => `Not shown: ${names} isn’t checked out on this Mac.`,
  loading: LOADING_LABEL,
  unavailable: 'The dev server couldn’t read the index.',
} as const;
