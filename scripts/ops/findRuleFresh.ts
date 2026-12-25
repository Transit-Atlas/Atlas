/**
 * CIV-7185 part 5: how find-rule keeps its copies current. A run waits for each refresh and says so when one fails, so a
 * bug filed this morning is found this afternoon. Before this, the GitHub titles and Ryan's Linear answers were refreshed
 * in the background, only when over a day old, and a failure was silent.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { ISSUES_REPO } from '../agents/lib/github';
import { issuesFile } from './findRule';

/** A run reads a copy up to this old without asking again; a search before filing never does (maxAgeMs 0). */
const MAX_AGE_MS = 15 * 60 * 1000;
/** A partial refresh asks for everything changed since the last one began, less this, so nothing falls between two. */
const OVERLAP_MS = 5 * 60 * 1000;

export interface RefreshOptions { now?: number; maxAgeMs?: number }

/**
 * Refreshes one copy when it is missing or too old. `load` gets the copy's text and the time to ask for changes from (both
 * null when there is no copy) and returns the whole new text. Returns null when the copy is current, or the line to print
 * when it couldn't be: why, and how old the copy is that gets searched instead.
 */
export async function refreshCopy(file: string, what: string, load: (old: string | null, since: string | null) => Promise<string>, { now = Date.now(), maxAgeMs = MAX_AGE_MS }: RefreshOptions = {}): Promise<string | null> {
  const mtime = existsSync(file) ? statSync(file).mtimeMs : null;
  if (mtime != null && now - mtime <= maxAgeMs) return null;
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    const text = await load(mtime == null ? null : readFileSync(file, 'utf8'), mtime == null ? null : new Date(mtime - OVERLAP_MS).toISOString());
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(tmp, text);
    // Dated when the refresh began: what changes while it runs is asked for again next time.
    utimesSync(tmp, now / 1000, now / 1000);
    renameSync(tmp, file);
    return null;
  } catch (e) {
    rmSync(tmp, { force: true });
    const why = reason(e);
    return mtime == null
      ? `WARNING: ${what} were NOT searched. The refresh failed (${why}) and there is no saved copy.`
      : `WARNING: the refresh of ${what} failed (${why}). Any filed or changed since ${new Date(mtime).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })} are missing or out of date below.`;
  }
}

/** Why something failed, in one short line: gh's own message, without the command it ran. */
export function reason(e: unknown): string {
  const stderr = (e as { stderr?: unknown })?.stderr;
  const text = typeof stderr === 'string' && stderr.trim() ? stderr : e instanceof Error ? e.message : String(e);
  return text.trim().split('\n')[0].slice(0, 160);
}

/** Runs gh, read-only, and returns what it prints. A test passes its own. */
export type Gh = (args: string[]) => Promise<string>;
export const gh: Gh = async args => (await promisify(execFile)('gh', args, { maxBuffer: 256 * 1024 * 1024, timeout: 90_000 })).stdout;

export interface GithubBug {
  number: number; title: string; body: string | null; state: string; state_reason: string | null;
  created_at: string; closed_at: string | null; pull_request?: unknown;
}

/** Every GitHub issue changed since a time, open and closed. The list, not GitHub's search, which lags behind new issues. */
export async function githubIssuesSince(since: string, run: Gh = gh): Promise<GithubBug[]> {
  const pages = JSON.parse(await run(['api', '--paginate', '--slurp', `repos/${ISSUES_REPO}/issues?state=all&per_page=100&since=${since}`])) as GithubBug[][];
  return pages.flat().filter(i => !i.pull_request);
}

interface IssueTitle { number: number; title: string; state: string }

/** The GitHub issue titles' copy: everything the first time (about 15 seconds), then only what changed (about 2). */
export function refreshGithubTitles({ run = gh, home, ...options }: RefreshOptions & { run?: Gh; home?: string } = {}): Promise<string | null> {
  return refreshCopy(issuesFile(home), 'GitHub issues', async (old, since) => {
    let kept: IssueTitle[] | null = null;
    try { kept = old == null ? null : JSON.parse(old) as IssueTitle[]; } catch { /* a damaged copy is fetched whole */ }
    if (!kept || !since) {
      const all = JSON.parse(await run(['issue', 'list', '--repo', ISSUES_REPO, '--state', 'all', '--limit', '10000', '--json', 'number,title,state'])) as IssueTitle[];
      if (!all.length) throw new Error('GitHub gave no issues');
      return JSON.stringify(all);
    }
    const byNumber = new Map(kept.map(i => [i.number, i]));
    for (const { number, title, state } of await githubIssuesSince(since, run)) byNumber.set(number, { number, title, state });
    return JSON.stringify([...byNumber.values()].sort((a, b) => b.number - a.number));
  }, options);
}
