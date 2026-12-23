// CIV-6880: scripts/ops/cloud-job.sh runs a heavy job named by a tag's message in GitHub Actions and hands back what it made.
// These run the real script in a small git repo, so what comes back (and what never does) is checked, not described.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { feedRequests } from '../ops/cloudJobFeeds';

const SCRIPT = resolve('scripts/ops/cloud-job.sh');

function runJob(message: string, files: Record<string, string>) {
  const base = mkdtempSync(join(tmpdir(), 'cloud-job-'));
  const repo = join(base, 'repo');
  const scratch = join(base, 'scratch');
  const out = join(base, 'out');
  mkdirSync(repo); mkdirSync(scratch);
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, stdio: 'pipe' });
  for (const [path, body] of Object.entries({ '.gitignore': 'tmp\nnode_modules\n', ...files })) {
    mkdirSync(join(repo, path, '..'), { recursive: true });
    writeFileSync(join(repo, path), body);
  }
  if (files['bin/vite']) { mkdirSync(join(repo, 'node_modules/.bin'), { recursive: true }); writeFileSync(join(repo, 'node_modules/.bin/vite'), files['bin/vite'], { mode: 0o755 }); }
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'x');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  writeFileSync(join(base, 'message.txt'), message.replaceAll('HEAD_SHA', head));
  let code = 0;
  try {
    execFileSync('bash', [SCRIPT, join(base, 'message.txt'), out], { cwd: repo, stdio: 'pipe', env: { ...process.env, CLOUD_JOB_TMP: scratch } });
  } catch (err) { code = (err as { status: number }).status; }
  const read = (path: string) => existsSync(join(out, path)) ? readFileSync(join(out, path), 'utf8') : null;
  return { code, read };
}

describe('cloud-job.sh', { timeout: 30_000 }, () => {
  it('hands back tracked changes as a patch and tmp/ files as files, but never a zip or a feed', () => {
    const r = runJob('tool=bash\narg=job.sh\narg=two words\n', {
      'job.sh': 'echo "got $1"; echo new > pins.txt; mkdir -p tmp/feeds tmp/o; echo r > tmp/o/r.json; echo z > tmp/o/a.zip; echo f > tmp/feeds/f.txt\n',
      'pins.txt': 'old\n',
    });
    expect(r.code).toBe(0);
    expect(r.read('output.txt')).toBe('got two words\n');
    expect(r.read('changes.patch')).toMatch(/-old\n\+new/);
    expect(r.read('tmp/o/r.json')).toBe('r\n');
    expect(r.read('tmp/o/a.zip')).toBeNull();
    expect(r.read('tmp/feeds/f.txt')).toBeNull();
  });

  it('places the scratch files sent with it, and returns only what the job wrote beside them', () => {
    const r = runJob('tool=bash\ndir=/tmp/civ-1\narg=job.sh\n', {
      'job.sh': 'cat "$CLOUD_JOB_TMP/civ-1/in.txt" > "$CLOUD_JOB_TMP/civ-1/out.txt"\n',
      '_cloud-job/tmp/civ-1/in.txt': 'sent\n',
    });
    expect(r.code).toBe(0);
    expect(r.read('scratch/civ-1/out.txt')).toBe('sent\n');
    expect(r.read('changes.patch')).toBe('');
  });

  it('checks out another version beside this one, and returns none of its files', () => {
    const r = runJob('tool=bash\nalso=HEAD_SHA tmp/also/main\narg=job.sh\n', {
      'job.sh': 'echo changed > a.txt; cat tmp/also/main/a.txt a.txt; echo x > tmp/also/main/new.txt\n', 'a.txt': 'first\n',
    });
    expect(r.read('output.txt')).toBe('first\nchanged\n');
    expect(r.code).toBe(0);
    expect(r.read('tmp/also/main/new.txt')).toBeNull();
    expect(r.read('changes.patch')).not.toContain('also');
  });

  it('starts the dev server before the job, and refuses when it does not start', () => {
    const vite = "#!/usr/bin/env node\nif (process.env.ATLAS_SKIP_ENV_CHECK !== '1') process.exit(1);\nrequire('node:http').createServer((q, r) => r.end('page')).listen(+process.argv[process.argv.indexOf('--port') + 1], '127.0.0.1');\n";
    const port = 20000 + (process.pid % 20000);
    const job = { 'job.sh': `curl -s http://127.0.0.1:${port}/x\n` };
    const up = runJob(`tool=bash\nserve=${port}\nbrowser=1\narg=job.sh\n`, { ...job, 'bin/vite': vite });
    expect(up.read('output.txt')).toBe('page');
    const down = runJob(`tool=bash\nserve=${port}\narg=job.sh\n`, { ...job, 'bin/vite': '#!/bin/sh\necho no port; exit 1\n' });
    expect(down.code).toBe(2);
    expect(down.read('output.txt')).toMatch(/did not start: .*no port/);
  });

  it("keeps a failing job's exit code and still hands back its files", () => {
    const r = runJob('tool=bash\narg=job.sh\n', { 'job.sh': 'mkdir -p tmp; echo half > tmp/half.txt; exit 3\n' });
    expect(r.code).toBe(3);
    expect(r.read('exit-code.txt')).toBe('3\n');
    expect(r.read('tmp/half.txt')).toBe('half\n');
  });

  it('refuses another tool, an inline script, a variable that is not ATLAS_*, and an odd folder', () => {
    for (const message of ['tool=curl\narg=job.sh\n', 'tool=bash\narg=-c\narg=ls\n', 'tool=bash\nenv=PATH=/x\narg=job.sh\n', 'tool=bash\ndir=/tmp/..\narg=job.sh\n', 'tool=bash\nserve=80;x\narg=job.sh\n', 'tool=bash\nalso=main tmp/also/main\narg=job.sh\n', 'tool=bash\nalso=HEAD_SHA /etc/x\narg=job.sh\n', 'tool=bash\nrm=1\narg=job.sh\n']) {
      const r = runJob(message, { 'job.sh': 'echo ran\n' });
      expect(r.code).toBe(2);
      expect(r.read('output.txt')).toMatch(/^cloud job refused/);
    }
  });
});

describe('the feeds a cloud job asks for', () => {
  it('reads a slug, or one archived zip of it, and refuses a path', () => {
    expect(feedRequests('tool=tsx\nfeed=barrie\nfeed=nice@20270424-98e5\narg=a.ts')).toEqual([{ slug: 'barrie', name: null }, { slug: 'nice', name: '20270424-98e5' }]);
    expect(() => feedRequests('feed=../x')).toThrow(/Not a feed/);
    expect(() => feedRequests('feed=barrie@a/b')).toThrow(/Not a feed/);
  });
});

describe('worker-check-tag.yml', () => {
  type Step = { name?: string; run?: string; env?: Record<string, string> };
  const wf = load(readFileSync('.github/workflows/worker-check-tag.yml', 'utf8')) as { jobs: Record<string, { if?: string; needs?: string[]; steps: Step[] }> };
  it('runs a tag as a check or as a job, never both, and deletes the tag after either', () => {
    expect(wf.jobs.job.if).toBe("startsWith(github.ref_name, 'wcheck/job-')");
    expect(wf.jobs.check.if).toBe("${{ !startsWith(github.ref_name, 'wcheck/job-') }}");
    expect(wf.jobs['delete-tag'].needs).toEqual(['check', 'job']);
  });
  it('gives only the feed step keys, and only the read-only ones', () => {
    const keyed = wf.jobs.job.steps.filter(s => JSON.stringify(s.env ?? {}).includes('secrets.R2_'));
    expect(keyed.map(s => s.name)).toEqual(['Read the feeds it asked for (read-only)']);
    expect(keyed[0].env?.R2_ACCESS_KEY_ID).toBe('${{ secrets.R2_RO_ACCESS_KEY_ID }}');
    expect(keyed[0].env?.R2_SECRET_ACCESS_KEY).toBe('${{ secrets.R2_RO_SECRET_ACCESS_KEY }}');
  });
});
