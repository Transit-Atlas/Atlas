/**
 * CIV-5123 (Ryan picked a new Research page under /internal; "ideally minimal work to make them"): every study and dataset,
 * read from the two indexes that already list them, never a hand-typed copy, so a new study shows up once it is indexed:
 * - Atlas-Internal `studies/INDEX.md` (the test write-ups: pipeline studies, decision reads, MCP rounds);
 * - Atlas-Editorial `research/INDEX.md` (research studies and datasets, the fare databases included).
 * The dev server reads both checkouts (local-api/researchIndex.ts) and serves the rows at RESEARCH_INDEX_DEV_URL; the
 * page is local only, like the rest of /internal. This file holds the parsing and the page's words.
 */
import { LOADING_LABEL } from './noticeCopy/emptyStates';

/** The dev server's address for the rows (vite.config.ts; never served by a build). */
export const RESEARCH_INDEX_DEV_URL = '/dev-research-index.json';

/** Where each index's links open: the private repos on GitHub (Ryan is signed in; the checkouts are only on the Mac). */
export const INTERNAL_STUDIES_BASE = 'https://github.com/Transit-Atlas/Atlas-Internal/blob/main/studies/';
export const EDITORIAL_RESEARCH_BASE = 'https://github.com/Civic-Minds/Atlas-Editorial/blob/main/research/';

export type ResearchSource = 'internal' | 'editorial';

export interface ResearchRow {
  source: ResearchSource;
  /** YYYY-MM-DD, or YYYY-MM when the index gives only a month; null when it gives none. */
  date: string | null;
  title: string;
  /** The write-up's address on GitHub. */
  href: string;
  /** Its index's own path for the write-up (relative to the index), so the dev server can read its Status line. */
  path: string;
  /** The index's kind column (Internal), or the section it is listed under (Editorial). */
  kind: string;
  /** The write-up's own Status line, when it has one (filled in by the dev server). */
  status: string | null;
  /** What it found: the Outcome column (Internal) or the line after the link (Editorial). */
  summary: string;
}

export interface ResearchIndexResponse {
  rows: ResearchRow[];
  /** Each index the dev server couldn't read (its checkout is missing), named by source. */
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

/** Atlas-Internal studies/INDEX.md: one table row per write-up (Date | Write-up | Kind | Question | Outcome | Linear). */
export function parseInternalIndex(md: string): ResearchRow[] {
  const rows: ResearchRow[] = [];
  for (const line of md.split('\n')) {
    const cells = line.split('|').slice(1, -1).map(c => c.trim());
    if (cells.length < 5 || !/^\d{4}-\d{2}-\d{2}$/.test(cells[0])) continue;
    const link = LINK.exec(cells[1]);
    if (!link) continue;
    rows.push({
      source: 'internal', date: cells[0], title: link[1], href: githubHref(INTERNAL_STUDIES_BASE, link[2]), path: link[2],
      kind: cells[2], status: null, summary: plain(cells[4]),
    });
  }
  return rows;
}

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
    const row: ResearchRow = {
      source: 'editorial', date, title: plain(title),
      href: path ? githubHref(EDITORIAL_RESEARCH_BASE, path) : '', path, kind: section, status: null, summary: plain(rest),
    };
    rows.push(row);
    open = row;
  }
  return rows.filter(r => r.href);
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
 * CIV-5232 (Ryan, 2026-12-12: "i meant just editorial and like data research not internal"): the page lists Atlas-Editorial's
 * research only; the internal studies (decision reads, MCP rounds, pipeline studies) stay in Atlas-Internal's studies/INDEX.md.
 */
export const pageRows = (rows: readonly ResearchRow[]): ResearchRow[] => newestFirst(rows.filter(r => r.source === 'editorial'));

export const INTERNAL_RESEARCH_COPY = {
  title: 'Research',
  card: 'Every editorial and data study, with its status, date and write-up.',
  lead: 'Every editorial and data study, newest first, from the Atlas-Editorial index.',
  columns: { date: 'Date', title: 'Write-up', kind: 'Kind', status: 'Status', summary: 'What it found', source: 'Repo' },
  sources: { internal: 'Atlas-Internal', editorial: 'Atlas-Editorial' } satisfies Record<ResearchSource, string>,
  missing: (names: string) => `Not shown: ${names} isn’t checked out on this Mac.`,
  loading: LOADING_LABEL,
  unavailable: 'The dev server couldn’t read the indexes.',
} as const;
