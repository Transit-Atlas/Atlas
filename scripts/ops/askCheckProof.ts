/**
 * CIV-7759 (Ryan, December 28, 2026, picked 1): the merge check also accepts a difference that main already has, or that a dated
 * decision already covers, with proof the reviewer saved. This reads that proof: the commits, the pictures, the decision log and the
 * ruling on Linear. What it can't read is refused. It can't tell who filled the outcome in, so the brief and the rules say it is
 * the reviewer, never the chat that built the change.
 */
import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { atlasInternalDir } from '../lib/atlasInternal';
import type { AskRecord } from './askCheck';
import { decisionsIn, type Decision } from './decidedBy';

/** All three have to be answered "false" by the reviewer: these are never settled this way. */
export interface Touches { hisWords: boolean; newWords: boolean; colourFilterOrNumber: boolean }
/** "The live version already does this": both commits, and a picture of each. */
export interface LiveOutcome { live: { main: string; branch: string; pictures: string[] }; touches: Touches }
/** "Already decided": a log entry (decisions/2026-12.md#CIV-1) or a Strategy ruling (the link to its Linear comment), who decided it and when. */
export interface DecidedOutcome { decided: { link: string; by: string; date: string }; touches: Touches }

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
const works = (...args: string[]) => { try { git(...args); return true; } catch { return false; } };

/** The check records' folder: in the git folder all worktrees share, so a worker's check is there for the merge. */
export const recordsDir = (): string => join(resolve(git('rev-parse', '--path-format=absolute', '--git-common-dir').trim()), 'ask-checks');
export const picturesDir = (): string => join(recordsDir(), 'pictures');

type Reviewed = Pick<AskRecord, 'commit' | 'at' | 'carried'>;
/** The commit the reviewer looked at, not one the record was carried to since. */
const reviewedCommit = (r: Reviewed): string => r.carried?.[0]?.from ?? r.commit;

function pictureProblem(file: string, since: string): string | null {
  let real: string, stat;
  try { real = realpathSync(file); stat = statSync(real); } catch { return `the picture ${file} isn't there`; }
  let folder: string;
  try { folder = realpathSync(picturesDir()); } catch { return 'no pictures were saved'; }
  if (!real.startsWith(folder + sep)) return `the picture ${file} isn't in ${folder}, so it could go missing`;
  const head = Buffer.alloc(12), fd = openSync(real, 'r');
  try { readSync(fd, head, 0, 12, 0); } finally { closeSync(fd); }
  if (!(head.toString('latin1', 1, 4) === 'PNG' || (head[0] === 0xff && head[1] === 0xd8) || head.toString('latin1', 8, 12) === 'WEBP')) return `${file} isn't a picture`;
  return stat.mtimeMs < Date.parse(since) ? `the picture ${file} is older than the review` : null;
}

/** Why the proof that main already does this doesn't hold, or null. */
export function liveProblem({ live }: LiveOutcome, record: Reviewed): string | null {
  const { main, branch, pictures } = live ?? {}, sha = /^[0-9a-f]{7,40}$/, seen = reviewedCommit(record);
  if (!sha.test(main ?? '') || !sha.test(branch ?? '')) return 'needs both commits: "main" and "branch"';
  if (!seen.startsWith(branch)) return `gives ${branch.slice(0, 7)} as the branch's commit, but the review was of ${seen.slice(0, 7)}`;
  if (!works('merge-base', '--is-ancestor', main, 'main')) return `gives ${main.slice(0, 7)} as main's commit, which isn't on main`;
  if (works('merge-base', '--is-ancestor', seen, main)) return `gives ${main.slice(0, 7)} as main's commit, which already holds this branch`;
  if (!Array.isArray(pictures) || pictures.length !== 2 || pictures[0] === pictures[1] || !pictures.every(p => typeof p === 'string')) return 'needs two "pictures": main\'s, then the branch\'s';
  return pictures.map(p => pictureProblem(p, record.at)).find(Boolean) ?? null;
}

const ENTRY = /(?:^|\/)decisions\/(\d{4}-\d\d\.md)#(CIV-\d+)$/;
export const RULING = /^https:\/\/linear\.app\/[^/]+\/issue\/(CIV-\d+)(?:\/[^#]*)?#comment-([0-9a-f]{8})[0-9a-f-]*$/;
export interface Ruling { body: string; createdAt: string; editedAt?: string | null }
/** The Linear comments these outcomes link to, read by askCheckLinear.ts before the record is judged. */
export const rulings = new Map<string, Ruling>();

const easternDay = (at: string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

/** The log's entry as it stood when the review started, so one written or backdated afterwards proves nothing. */
function entryProblem(file: string, item: string, by: string, date: string, at: string): string | null {
  const dir = atlasInternalDir(), path = `docs/product/decisions/${file}`;
  const read = (commit: string): Decision[] => decisionsIn(git('-C', dir, 'show', `${commit}:${path}`)).filter(d => d.date === date && d.items.includes(item));
  let then: Decision[], now: Decision[];
  try {
    const commit = git('-C', dir, 'rev-list', '-1', `--before=${at}`, 'HEAD', '--', path).trim();
    then = commit ? read(commit) : [];
    now = read('HEAD');
  } catch { return `points to ${file}, which couldn't be read in Atlas-Internal`; }
  if (!then.length) return now.length ? `points to a decision logged after the review started` : `points to a decision of ${date} for ${item}, which isn't in ${file}`;
  // Who decided can have been filled in on an older entry since.
  const said = [...then, ...now].flatMap(d => d.by ?? []);
  return said.includes(by) ? null : `says ${by} decided it, but the entry says ${said[0] ?? 'nobody'}`;
}

/** Why the proof that this was decided before doesn't hold, or null. */
export function decidedProblem({ decided }: DecidedOutcome, record: Reviewed): string | null {
  const { link, by, date } = decided ?? {};
  if (by !== 'Ryan' && by !== 'Strategy') return 'doesn\'t say who decided it: "by" is "Ryan" or "Strategy"';
  if (!/^\d{4}-\d\d-\d\d$/.test(date ?? '')) return 'doesn\'t say when it was decided: "date" is like "2026-12-28"';
  const entry = ENTRY.exec(link ?? ''), ruling = RULING.exec(link ?? '');
  if (entry) return entryProblem(entry[1], entry[2], by, date, record.at);
  if (!ruling) return 'needs a "link" to the log entry (decisions/2026-12.md#CIV-1) or to the Linear comment with Strategy\'s ruling';
  if (by === 'Ryan') return 'rests on a Linear comment for Ryan\'s decision: link its entry in the decision log';
  const said = rulings.get(link);
  if (!said) return `points to a comment on ${ruling[1]} that couldn't be read from Linear`;
  if (!/\bStrategy\b/.test(said.body)) return `points to a comment on ${ruling[1]} that doesn't name Strategy`;
  if (easternDay(said.createdAt) !== date) return `gives ${date}, but that comment is of ${easternDay(said.createdAt)}`;
  if ([said.createdAt, said.editedAt].some(t => t && Date.parse(t) >= Date.parse(record.at))) return 'points to a ruling written or edited after the review started';
  return null;
}
