/**
 * CIV-3259 (Ryan, 2026-11-28: "My biggest concern is the different versions of MCP becoming out of date - we had that
 * yesterday where they became out of sync between the cloud version and the desktop version"): the Mac MCP
 * (atlas-studio-dev) knows its own commit, the hosted MCP gives its commit at /health?check=1 (BUILD_SHA), and this says
 * whether the two run the same MCP code. Commits that differ only outside the MCP's code count as the same.
 *
 * Used by atlas-mcp.ts at start (a warning on stderr, and the commit in its server version) and by `npm run mcp:versions`
 * for the manager's hourly check-in.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_PILOT_ORIGIN } from '../shared/mcpTesters';
import { WORKER_HEALTH_PATH } from '../shared/rules/paths';
import { cutList } from './listCut.js';

/** The repo the running MCP's code comes from: found from this file, never from the working folder (#1968). */
export const MCP_REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The folders the MCP's answers are built from (the Worker bundles the same through mcp). */
export const MCP_CODE_PATHS = ['mcp', 'shared', 'src', 'local-api', 'workers/atlas-mcp'] as const;

/** Tests and notes in those folders don't change an answer. */
const NOT_CODE = [':(exclude,glob)**/__tests__/**', ':(exclude,glob)**/*.test.ts', ':(exclude,glob)**/*.md'];

export type Git = (args: string[]) => string;
export const gitIn = (root: string): Git => args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/**
 * CIV-5498: a hash of the MCP's code as committed (every file under MCP_CODE_PATHS but tests and notes, by git's blob ids), so
 * any change to the code that answers moves it, and a commit that changes nothing there keeps it. The daily deploy passes it
 * to the hosted Worker (CODE_HASH); the Mac MCP reads it from its checkout. Null outside a git checkout.
 */
export function mcpCodeHash(git: Git = gitIn(MCP_REPO_ROOT), rev = 'HEAD'): string | null {
  try {
    const listing = git(['ls-tree', '-r', rev, '--', ...MCP_CODE_PATHS]).split('\n')
      .filter(l => l && !/\/__tests__\/|\.test\.ts$|\.md$/.test(l.split('\t')[1] ?? ''));
    return listing.length ? createHash('sha1').update(listing.join('\n')).digest('hex') : null;
  } catch { return null; }
}

/** The commit the Mac MCP runs (its checkout's HEAD), or null outside a git checkout. */
export function localBuild(git: Git = gitIn(MCP_REPO_ROOT)): string | null {
  try { return git(['rev-parse', 'HEAD']) || null; } catch { return null; }
}

/** The commit the hosted MCP runs, from its health check, or null when it can't be read. */
export async function hostedBuild(origin = MCP_PILOT_ORIGIN, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetcher(`${origin}${WORKER_HEALTH_PATH}?check=1`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const build = ((await res.json()) as { build?: unknown }).build;
    return typeof build === 'string' && /^[0-9a-f]{7,40}$/.test(build) ? build : null;
  } catch { return null; }
}

export type VersionCompare =
  | { state: 'same'; local: string; hosted: string }
  | { state: 'same-code'; local: string; hosted: string }
  | { state: 'differs'; local: string; hosted: string; mac: 'ahead' | 'behind' | 'apart'; files: string[] }
  | { state: 'unknown'; local: string | null; hosted: string | null; why: string };

/** Whether the Mac and hosted MCPs run the same MCP code. */
export function compareBuilds(local: string | null, hosted: string | null, git: Git = gitIn(MCP_REPO_ROOT)): VersionCompare {
  if (!local) return { state: 'unknown', local, hosted, why: "the Mac MCP's commit can't be read" };
  if (!hosted) return { state: 'unknown', local, hosted, why: "the hosted MCP's commit can't be read" };
  if (local.startsWith(hosted) || hosted.startsWith(local)) return { state: 'same', local, hosted };
  const has = (sha: string) => { try { git(['cat-file', '-e', `${sha}^{commit}`]); return true; } catch { return false; } };
  if (!has(hosted)) return { state: 'unknown', local, hosted, why: `the hosted commit ${hosted.slice(0, 7)} isn't in this checkout (fetch first)` };
  const ancestor = (a: string, b: string) => { try { git(['merge-base', '--is-ancestor', a, b]); return true; } catch { return false; } };
  const files = git(['diff', '--name-only', hosted, local, '--', ...MCP_CODE_PATHS, ...NOT_CODE]).split('\n').filter(Boolean);
  if (!files.length) return { state: 'same-code', local, hosted };
  return { state: 'differs', local, hosted, mac: ancestor(hosted, local) ? 'ahead' : ancestor(local, hosted) ? 'behind' : 'apart', files };
}

/** One plain line saying how the two compare. */
export function versionLine(c: VersionCompare): string {
  const s = (x: string | null) => (x ? x.slice(0, 7) : 'unknown');
  if (c.state === 'same') return `Mac and hosted MCP run the same commit (${s(c.local)}).`;
  if (c.state === 'same-code') return `Mac MCP ${s(c.local)} and hosted MCP ${s(c.hosted)} differ only outside the MCP's code: same answers.`;
  if (c.state === 'unknown') return `Can't compare the Mac and hosted MCP: ${c.why}.`;
  const where = c.mac === 'ahead' ? 'the Mac has MCP changes the hosted one doesn\'t yet (unpushed or not deployed)'
    : c.mac === 'behind' ? 'the Mac is behind the hosted MCP: pull main'
      : 'the two are on different lines of work';
  const cut = cutList(c.files, 5);
  const files = cut.truncated ? `${cut.rows.join(', ')} and ${cut.leftOut} more` : c.files.join(', ');
  return `Warning: Mac MCP ${s(c.local)} and hosted MCP ${s(c.hosted)} run different MCP code; ${where}. Changed: ${files}.`;
}
