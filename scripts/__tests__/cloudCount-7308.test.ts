// CIV-7308: a cloud count stopped at its time limit hands back the agencies it finished, and the next run carries on from them.
// These run the real cloud-job.sh and count-each.ts in a small git repo, twice where it matters.
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COUNT_UNFINISHED, countItems } from '../ops/countEach';

const KEY = '0123456789abcdef';
const COUNT = `${resolve('node_modules/.bin/tsx')} ${resolve('scripts/ops/count-each.ts')}`;
// The Mac has no `timeout`; GitHub's machines do. Same arguments: -k <seconds> <minutes>m <command…>.
const TIMEOUT = `#!/usr/bin/env node
const [, , , , limit, cmd, ...args] = process.argv;
const child = require('node:child_process').spawn(cmd, args, { stdio: 'inherit', detached: true });
let late = false;
setTimeout(() => { late = true; process.kill(-child.pid, 'SIGTERM'); }, parseFloat(limit) * 60000);
child.on('close', code => process.exit(late ? 124 : code ?? 1));
`;

interface Job { one: string; carriesOn?: boolean; items?: string; feed?: string; after?: string; from?: string; vars?: Record<string, string>; message?: string }

/** Runs a count of `items`, `one` being the script each gets; `from` is an earlier run's out folder to carry on from. */
function run({ one, carriesOn = false, items = 'a,b,c', feed = 'v1', after = '', from, vars = {}, message = '' }: Job) {
  const base = mkdtempSync(join(tmpdir(), 'cloud-count-'));
  const repo = join(base, 'repo'), out = join(base, 'out'), bin = join(base, 'bin');
  mkdirSync(join(repo, 'tmp/feeds'), { recursive: true }); mkdirSync(bin);
  const write = (path: string, body: string) => writeFileSync(join(repo, path), body);
  write('.gitignore', 'tmp\n'); write('tmp/feeds/x.txt', feed); write('one.sh', one);
  write('job.sh', `${COUNT} --items=${items} -- bash one.sh {} > all.txt ${carriesOn ? '' : '|| exit $?'}\necho "total: $(tr '\\n' ' ' < all.txt)"\n${after}\n`);
  if (from) cpSync(join(from, 'tmp/cloud-count'), join(repo, 'tmp/cloud-count'), { recursive: true });
  if (!onPath('timeout')) { writeFileSync(join(bin, 'timeout'), TIMEOUT); chmodSync(join(bin, 'timeout'), 0o755); }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'pipe' });
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'x');
  writeFileSync(join(base, 'message.txt'), `tool=bash\ncount=${KEY}\n${message}arg=job.sh\n`);
  let code = 0;
  try {
    execFileSync('bash', [resolve('scripts/ops/cloud-job.sh'), join(base, 'message.txt'), out], { cwd: repo, stdio: 'pipe', env: { ...process.env, ATLAS_CLOUD_DATA: '', PATH: `${bin}:${process.env.PATH}`, ...vars } });
  } catch (err) { code = (err as { status: number }).status; }
  const read = (path: string) => existsSync(join(out, path)) ? readFileSync(join(out, path), 'utf8') : '';
  const saved = existsSync(join(out, 'tmp/cloud-count', KEY)) ? readdirSync(join(out, 'tmp/cloud-count', KEY), { recursive: true }).map(String).filter(f => f.endsWith('.json.gz')).map(f => f.replace(/^.*\/|\.json\.gz$/g, '')).sort() : [];
  return { code, out, saved, text: read('output.txt'), count: read('count.txt').trim(), ran: read('tmp/ran.txt').split('\n').filter(Boolean), patch: read('changes.patch') };
}
const onPath = (name: string) => (process.env.PATH ?? '').split(':').some(d => existsSync(join(d, name)));
const QUICK = 'echo "$1" >> tmp/ran.txt; echo "$1=$(printf %s "$1" | cksum | cut -c1-3)"\n';

describe('a cloud count that saves as it goes', { timeout: 90_000 }, () => {
  it('stopped at its limit, keeps what it finished, and the next run gives the same total as an unbroken one', () => {
    const whole = run({ one: QUICK });
    expect(whole.code).toBe(0);
    expect(whole.text).toMatch(/^Count finished: 3 of 3 done, 3 by this run and 0 by an earlier one\.\n\ntotal: a=/);

    const stopped = run({ one: `[ "$1" != b ] || sleep 300\n${QUICK}`, vars: { CLOUD_JOB_MINUTES: '0.2' } });
    expect(stopped.code).toBe(124);
    expect(stopped.text).toMatch(/^COUNT NOT FINISHED: 1 of 3 done, 2 not done\. .*\nNot done: b c\n/);
    expect(stopped.text).not.toContain('total:');
    expect(stopped.count).toBe('1 3 1');
    expect(stopped.saved).toEqual(['a']);

    const resumed = run({ one: QUICK, from: stopped.out });
    expect(resumed.code).toBe(0);
    expect(resumed.ran).toEqual(['b', 'c']);
    expect(resumed.count).toBe('3 3 2');
    expect(resumed.text.split('\n').slice(1)).toEqual(whole.text.split('\n').slice(1));
    expect(resumed.patch).not.toContain('cloud-count');
  });

  it('keeps the finished ones when an agency fails, and prints none of their figures as a total', () => {
    const r = run({ one: `[ "$1" != c ] || exit 9\n${QUICK}` });
    expect(r.code).toBe(1);
    expect(r.saved).toEqual(['a', 'b']);
    expect(r.text).toMatch(/^COUNT NOT FINISHED: 2 of 3 done/);
    expect(r.text).toContain('countEach: c failed: its command ended with exit 9');
    expect(r.text).not.toContain('total:');
  });

  it('starts again when a feed changed since the earlier run', () => {
    const first = run({ one: `[ "$1" != c ] || exit 9\n${QUICK}` });
    const again = run({ one: QUICK, from: first.out, feed: 'v2' });
    expect(again.ran).toEqual(['a', 'b', 'c']);
    expect(again.text).toContain('its 2 finished results were dropped');
    expect(again.patch).not.toContain('cloud-count');
  });

  it('keeps nothing from a job whose data was missing', () => {
    const said = run({ one: QUICK, after: 'echo "cloud job FAILED: it tried 2 times to read https://x directly"; exit 2' });
    expect(said.count).toMatch(/^discard /);
    expect(said.saved).toEqual([]);
    const noted = run({ one: `echo read >> "$CLOUD_GUARD_DIR/tries"\n[ "$1" != c ] || exit 9\n${QUICK}` });
    expect(noted.count).toMatch(/^discard /);
    expect(noted.saved).toEqual([]);
    expect(run({ one: QUICK, after: 'exit 3' }).count).toMatch(/^discard /);
  });

  it('is unfinished, not passed, when a script carries on past a part', () => {
    const r = run({ one: QUICK, carriesOn: true, message: 'env=ATLAS_COUNT_SHARE=0/2\n' });
    expect(r.text).toMatch(/^COUNT NOT FINISHED: 2 of 3 done/);
    expect(r.code).toBe(COUNT_UNFINISHED);
    expect(r.saved).toEqual(['a', 'c']);
    const last = run({ one: QUICK, from: r.out });
    expect(last.ran).toEqual(['b']);
    expect(last.count).toBe('3 3 1');
  });

  it('refuses a name or a limit it can\'t use', () => {
    expect(run({ one: QUICK, message: 'count=../x\n' }).text).toContain("not a count's name");
    expect(run({ one: QUICK, message: 'minutes=46\n' }).text).toContain('1 to 45 minutes');
  });
});

describe('countItems', () => {
  it('gives the order asked, whatever finished first, and refuses a list it could mix up', async () => {
    const wait: Record<string, number> = { a: 30, b: 1, c: 10 };
    const got = await countItems(['a', 'b', 'c'], async i => { await new Promise(r => setTimeout(r, wait[i])); return i; }, { jobs: 3 });
    expect([...got.values()]).toEqual(['a', 'b', 'c']);
    await expect(countItems(['a', 'a'], i => i)).rejects.toThrow('listed twice');
    await expect(countItems(['a/b'], i => i)).rejects.toThrow("can't name a file");
  });
});
