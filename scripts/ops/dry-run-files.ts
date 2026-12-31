/**
 * CIV-7328: a test rebuild's files, from one shared copy that every chat reads, in Atlas-worktrees/_dry-runs/.
 * It fetches only the files asked for and only once, and prints the folders to read them from.
 *
 *   npm run -s dry-run-files -- <run id> --only=ttc,njt [--what=agencies,days,report,compare] [--side=base|change] [--keep=CIV-1234]
 *   npm run -s dry-run-files -- <run id> --all …      every agency (about 1.8 GB a side)
 *   npm run -s dry-run-files -- --list                what is here, when it was last read, and its keep notes
 *   npm run -s dry-run-files -- --clear               clears what nobody has read for 2 days
 *
 * Without --what it brings the agencies' files; without --side, both sides. The report and compare files come whole.
 * After every download it clears runs nobody has read for 2 days, so nobody has to remember to. --keep=<item> holds a run
 * for as long as that Linear item is open. Never put your own work in there: use your item's own folder.
 * GitHub keeps the agencies' and day files for 2 days after the run.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { keychainKey, LINEAR_API } from './findRuleLinear';
import { clearUnread, fetchThenClear, filesOf, keepRun, markUsed, notFound, runFolder, saveFiles, sharedRuns, zipListing, type OpenItems, type ReadRange, type ZipFile } from './dryRunFiles';

const REPO = 'Transit-Atlas/Atlas';
const PARTS: Record<string, string> = { agencies: 'rebuild-all-agency-json-', days: 'rebuild-day-files-', report: 'rebuild-report-dry-run-', compare: 'dryrun-compare-' };
const args = process.argv.slice(2);
const arg = (name: string) => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const list = (name: string) => (arg(name) ?? '').split(',').filter(Boolean);
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

const mainCheckout = dirname(resolve(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim()));
const root = process.env.ATLAS_DRY_RUN_FILES ?? join(dirname(mainCheckout), 'Atlas-worktrees', '_dry-runs');

const isOpen: OpenItems = async items => {
  const key = keychainKey();
  if (!key) return null;
  try {
    const query = `query { ${items.map((id, i) => `i${i}: issue(id: "${id}") { identifier state { type } }`).join(' ')} }`;
    const res = await fetch(LINEAR_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query }) });
    const { data } = await res.json() as { data?: Record<string, { state: { type: string } } | null> };
    if (!res.ok || !data) return null;
    return new Map(items.flatMap((id, i) => (data[`i${i}`] ? [[id, !['completed', 'canceled', 'duplicate'].includes(data[`i${i}`]!.state.type)] as const] : [])));
  } catch { return null; }
};

async function clear(): Promise<void> {
  const { cleared, kept, left } = await clearUnread(root, isOpen);
  if (cleared.length) console.error(`Cleared ${cleared.map(r => r.run).join(', ')}, unread for 2 days (${gb(cleared.reduce((s, r) => s + r.bytes, 0))}).`);
  for (const r of kept) console.error(`Kept ${r.run}, unread for 2 days, for ${r.keep.join(', ')} (${gb(r.bytes)}).`);
  if (left.length) console.error(`Left alone, not saved by this command: ${left.map(f => join(root, f)).join(', ')}`);
}

/** Reads a saved GitHub file a piece at a time. Its address runs out after a few minutes, so a refused read asks for a new one. */
function artifactReader(id: number): ReadRange {
  const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
  const address = async () => {
    const res = await fetch(`https://api.github.com/repos/${REPO}/actions/artifacts/${id}/zip`, { redirect: 'manual', headers: { Authorization: `Bearer ${token}` } });
    const to = res.headers.get('location');
    if (!to) throw new Error(`GitHub gave no download address (${res.status}).`);
    return to;
  };
  let from = address();
  return async (a, b) => {
    for (let tries = 1; ; tries++) {
      try {
        const res = await fetch(await from, { headers: { Range: `bytes=${a}-${b - 1}` } });
        if (res.status !== 206) throw new Error(`the download answered ${res.status}`);
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length !== b - a) throw new Error('the download was cut short');
        return bytes;
      } catch (e) {
        if (tries === 3) throw e;
        from = address();
      }
    }
  };
}

async function get(run: string): Promise<void> {
  const [what, only, side] = [list('what').length ? list('what') : ['agencies'], list('only'), arg('side')];
  const unknown = what.filter(w => !PARTS[w]);
  if (unknown.length) throw new Error(`--what takes ${Object.keys(PARTS).join(', ')}, not ${unknown.join(', ')}`);
  if (side && side !== 'base' && side !== 'change') throw new Error('--side is base or change');
  if (!only.length && !args.includes('--all') && what.some(w => w === 'agencies' || w === 'days')) throw new Error('Name the agencies you need, --only=ttc,njt, or --all for every one.');
  if (existsSync(runFolder(root, run))) markUsed(root, run); // asked for, so never cleared below even if GitHub can't be asked
  const raw = execFileSync('gh', ['api', '--paginate', `repos/${REPO}/actions/runs/${run}/artifacts?per_page=100`, '-q', '.artifacts[] | [.id, .name, .size_in_bytes, .expired] | @tsv'], { encoding: 'utf8' });
  const saved = raw.split('\n').filter(Boolean).map(l => l.split('\t')).map(([id, name, size, expired]) => ({ id: Number(id), name, size: Number(size), expired: expired === 'true' }));
  markUsed(root, run);
  const seen: { part: string; files: ZipFile[] }[] = [];
  for (const w of what) {
    const found = saved.filter(a => a.name.startsWith(`${PARTS[w]}${run}`) && (w === 'compare' || !side || a.name.endsWith(`-${side}`)));
    if (!found.length) throw new Error(`Run ${run} has no ${w} files: it is still running, made none, or GitHub has dropped them.`);
    for (const a of found) {
      const part = `${w}${a.name.slice(PARTS[w].length + run.length)}`;
      if (a.expired) throw new Error(`GitHub has dropped run ${run}'s ${part} files (kept 2 days). What was saved before is in ${runFolder(root, run)}`);
      const read = artifactReader(a.id);
      const all = await zipListing(read, a.size);
      const wanted = only.length && (w === 'agencies' || w === 'days') ? filesOf(all, only) : all;
      if (w !== 'compare') seen.push({ part, files: all });
      const none = w === 'agencies' || w === 'days' ? only.filter(s => !filesOf(all, [s]).length) : [];
      if (none.length) console.error(`${part}: no file for ${none.join(', ')}`);
      if (!wanted.length) continue;
      const got = await saveFiles(root, run, part, wanted, read);
      console.error(`${part}: ${wanted.length} files, ${got} fetched now, ${wanted.length - got} already here.`);
      console.log(join(runFolder(root, run), part));
    }
  }
  for (const item of list('keep')) keepRun(root, run, item);
  for (const line of notFound(what.some(w => w === 'agencies' || w === 'days') ? only : [], side, seen)) {
    console.error(line);
    process.exitCode = 1;
  }
}

const run = args.find(a => /^\d+$/.test(a));
if (args.includes('--list')) {
  for (const r of sharedRuns(root)) console.log(`${r.run}  ${gb(r.bytes)}  last read ${r.lastUsed.toISOString().slice(0, 16)}Z${r.keep.length ? `  kept for ${r.keep.join(', ')}` : ''}`);
} else if (args.includes('--clear')) {
  await clear();
} else if (run) {
  await fetchThenClear(() => get(run), clear);
} else {
  console.log('Usage: npm run -s dry-run-files -- <run id> --only=ttc,njt [--what=agencies,days,report,compare] [--side=base|change] [--keep=CIV-1234] | <run id> --all | --list | --clear');
  process.exitCode = 1;
}
