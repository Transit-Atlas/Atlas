// CIV-6880: scripts/ops/cloud-job.sh runs a heavy job named by a tag's message in GitHub Actions and hands back what it made.
// These run the real script in a small git repo, so what comes back (and what never does) is checked, not described.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { jobReadsText, keptPart, packPart, publicDataAnswer, publicDataKey } from '../ops/cloudJobData';
import { feedRequests } from '../ops/cloudJobFeeds';

const SCRIPT = resolve('scripts/ops/cloud-job.sh');

function runJob(...given: Parameters<typeof makeJob>) {
  const { args, options, read } = makeJob(...given);
  let code = 0;
  try { execFileSync('bash', args, options); } catch (err) { code = (err as { status: number }).status; }
  return { code, read };
}
/** The same while this process goes on answering, for a job that reads from a server here. */
async function runJobAsync(...given: Parameters<typeof makeJob>) {
  const { args, options, read } = makeJob(...given);
  const code = await new Promise<number | null>(done => spawn('bash', args, { ...options, stdio: 'ignore' }).on('exit', done));
  return { code, read };
}
function makeJob(message: string, files: Record<string, string>, vars: Record<string, string> = {}) {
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
  if (files['bin/tsx']) writeFileSync(join(repo, 'node_modules/.bin/tsx'), files['bin/tsx'], { mode: 0o755 });
  git('init', '-q'); git('add', '-A', '-f'); git('commit', '-qm', 'x');
  if (files.hook) writeFileSync(join(repo, '.git/hooks/post-checkout'), files.hook, { mode: 0o755 });
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  writeFileSync(join(base, 'message.txt'), message.replaceAll('HEAD_SHA', head));
  const read = (path: string) => existsSync(join(out, path)) ? readFileSync(join(out, path), 'utf8') : null;
  return { args: [SCRIPT, join(base, 'message.txt'), out], options: { cwd: repo, stdio: 'pipe' as const, env: { ...process.env, CLOUD_JOB_TMP: scratch, ...vars } }, read };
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

  it("gives the other version its own modules when the repo's checkout hook linked them first", () => {
    const r = runJob('tool=bash\nalso=HEAD_SHA tmp/also/main\narg=job.sh\n', {
      'job.sh': '[ -d tmp/also/main/node_modules ] && [ ! -L tmp/also/main/node_modules ] && echo own; ls node_modules\n',
      'bin/vite': 'x', 'bin/tsx': '#!/bin/sh\n', hook: '#!/bin/sh\n[ -e node_modules ] || ln -s "$(git worktree list --porcelain | head -1 | cut -c10-)/node_modules" node_modules\n',
    });
    expect(r.read('output.txt')).toMatch(/^own\n/);
    expect(r.read('output.txt')).not.toContain('node_modules');
  });

  it('starts the dev server before the job, and refuses when it does not start', () => {
    const vite = "#!/usr/bin/env node\nif (process.env.ATLAS_SKIP_ENV_CHECK !== '1') process.exit(1);\nrequire('node:http').createServer((q, r) => r.end('page')).listen(+process.argv[process.argv.indexOf('--port') + 1], '127.0.0.1');\n";
    const port = 20000 + (process.pid % 20000);
    const job = { 'job.sh': `curl -s http://127.0.0.1:${port}/x; echo\n` };
    const up = runJob(`tool=bash\nserve=${port}\nbrowser=1\narg=job.sh\n`, { ...job, 'bin/vite': vite });
    expect(up.read('output.txt')).toBe('page\ncloud job: map pictures from this job have no street background (CIV-7571)\n');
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

describe('the dry runs a cloud job asks for (CIV-7067)', () => {
  const read = (message: string, names: string[]) => {
    const base = mkdtempSync(join(tmpdir(), 'cloud-dry-run-'));
    mkdirSync(join(base, 'bin'));
    // A stand-in gh: lists the run's files, and "downloads" one by writing its name into the folder asked for.
    writeFileSync(join(base, 'bin/gh'), '#!/usr/bin/env bash\nif [ "$1" = api ]; then printf "%s\\n" $NAMES; else while [ $# -gt 0 ]; do case "$1" in -n) n=$2 ;; -D) d=$2 ;; esac; shift; done; mkdir -p "$d"; echo "$n" > "$d/a.json"; fi\n', { mode: 0o755 });
    writeFileSync(join(base, 'message.txt'), message);
    const r = spawnSync('bash', [resolve('scripts/ops/cloud-job-dry-run.sh'), join(base, 'message.txt')], { cwd: base, encoding: 'utf8', env: { ...process.env, NAMES: names.join(' '), PATH: `${join(base, 'bin')}:${process.env.PATH}` } });
    const at = (dir: string) => existsSync(join(base, 'tmp/dry-run/77', dir, 'a.json')) ? readFileSync(join(base, 'tmp/dry-run/77', dir, 'a.json'), 'utf8').trim() : null;
    return { code: r.status, text: r.stdout, at };
  };
  const names = ['dryrun-compare-77', 'rebuild-all-agency-json-77-change', 'rebuild-all-agency-json-77-base', 'rebuild-report-dry-run-77-base', 'rebuild-day-files-77-change', 'archive-listing-77'];
  it("saves each version's files in a folder of its own, and the day files only when asked", () => {
    const r = read('tool=tsx\ndry-run=77\narg=a.ts', names);
    expect(r.code).toBe(0);
    expect([r.at('base'), r.at('change'), r.at('compare'), r.at('report-base'), r.at('days-change')])
      .toEqual(['rebuild-all-agency-json-77-base', 'rebuild-all-agency-json-77-change', 'dryrun-compare-77', 'rebuild-report-dry-run-77-base', null]);
    expect(read('dry-run=77@days', names).at('days-change')).toBe('rebuild-day-files-77-change');
    expect(read('dry-run=77', ['rebuild-all-agency-json-77']).at('change')).toBe('rebuild-all-agency-json-77');
  });
  it('fails, saying why, on a run with no agency files, and on anything but a run number', () => {
    expect(read('dry-run=77', ['archive-listing-77'])).toMatchObject({ code: 1, text: expect.stringMatching(/no agency files/) });
    expect(read('dry-run=../x', names)).toMatchObject({ code: 2, text: expect.stringMatching(/Not a dry run/) });
  });
});

describe('the public data a cloud job reads', () => {
  it('serves plain reads of one file only', () => {
    expect(publicDataKey('GET', '/atlas/release.json?v=1')).toBe('atlas/release.json');
    expect(publicDataKey('HEAD', '/atlas/a%20b.json')).toBe('atlas/a b.json');
    expect(publicDataKey('PUT', '/atlas/release.json')).toBeNull();
    expect(publicDataKey('GET', '/')).toBeNull();
  });

  it('says how many reads a job made as a count only, printed even when the job fails (CIV-6370)', () => {
expect(jobReadsText(1204, 15, { answered: 13000, stopped: null, problems: [] })).toBe("Storage reads for the files served to this job: 1204, and 15 listings. What its scripts read themselves is on their own lines. From earlier jobs' copy instead: 13000 files.\n");
expect(jobReadsText(1, 0, undefined, [['a/rows/8.json', 'ECONNRESET']])).toContain('Reads that failed: 1 (a/rows/8.json, ECONNRESET).');
    const wf = load(readFileSync('.github/workflows/worker-check-tag.yml', 'utf8')) as { jobs: { job: { steps: Array<{ name?: string; if?: string; run?: string }> } } };
    const names = wf.jobs.job.steps.map(s => s.name);
    const say = wf.jobs.job.steps.find(s => s.run?.includes('Storage reads for the files served to this job'));
    expect(say?.if).toBe('always()');
    expect(names.indexOf(say?.name)).toBeGreaterThan(names.indexOf('Run the job'));
  });
  it('ends its output with the reads, and fails a job whose release was rewritten under it (CIV-7613)', () => {
    const bin = mkdtempSync(join(tmpdir(), 'cloud-job-curl-'));
    const run = (says: string) => {
      writeFileSync(join(bin, 'curl'), `#!/bin/sh\necho "${says}"\n`, { mode: 0o755 });
      return runJob('tool=bash\narg=job.sh\n', { 'job.sh': 'echo counted\n' }, { ATLAS_CLOUD_DATA: 'http://127.0.0.1:1', PATH: `${bin}:${process.env.PATH}` });
    };
    const good = run('R2 reads by this job: 3'), stopped = run('R2 reads by this job: 3. STOPPED: rewritten');
    expect([good.code, good.read('output.txt')]).toEqual([0, 'counted\ncloud job: R2 reads by this job: 3\n']);
    expect([stopped.code, stopped.read('exit-code.txt')]).toEqual([3, '3\n']);
  });
  // CIV-8120: a script that catches a failed read and carries on once ended green, one agency short.
  const COUNTS = `const left = []; for (const a of ['ttc', 'yrt']) { try { const r = await fetch('${DEFAULT_R2_PUBLIC_URL}/atlas/' + a + '.json'); if (r.status === 404) continue; if (!r.ok) throw new Error(); await r.text(); left.push(a); } catch {} } console.log('counted ' + left.length);\n`;
  const serve = async (yrt: (n: number, res: import('node:http').ServerResponse) => void) => {
    let n = 0; const told: string[] = [];
    const server = createServer((req, res) => {
      if (req.method === 'POST') { let body = ''; req.on('data', d => { body += d; }).on('end', () => { told.push(body); res.writeHead(204).end(); }); return; }
      if (req.url === '/') { res.end(`Storage reads: 2.${told.length ? ` Reads that failed: 1 (${told[0]}, the connection dropped).` : ''}\n`); return; }
      if (req.url!.includes('yrt')) yrt(++n, res); else res.end('{}');
    });
    await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready));
    return { server, tries: () => n, at: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  };
  const counts = async (yrt: Parameters<typeof serve>[0]) => {
    const s = await serve(yrt);
    try { const r = await runJobAsync('tool=node\narg=count.mjs\n', { 'count.mjs': COUNTS, 'scripts/ops/cloud-job-fetch.mjs': readFileSync('scripts/ops/cloud-job-fetch.mjs', 'utf8') }, { ATLAS_CLOUD_DATA: s.at }); return { ...r, tries: s.tries() }; } finally { s.server.close(); }
  };
  it('fails a job that lost a file to a dropped connection, and names it, though its script ended well (CIV-8120)', async () => {
    const r = await counts((_, res) => res.destroy());
    expect([r.code, r.read('exit-code.txt'), r.tries]).toEqual([1, '1\n', 4]);
    expect(r.read('output.txt')).toContain('counted 1\n');
    expect(r.read('output.txt')).toContain('cloud job FAILED: 1 (atlas/yrt.json, the connection dropped) could not be read, so its figures are not complete.');
  });
  it('passes a job whose dropped connection worked when tried again, and one whose file is not there (CIV-8120)', async () => {
    const again = await counts((n, res) => (n < 3 ? res.destroy() : res.end('{}'))), none = await counts((_, res) => res.writeHead(404).end());
    expect([again.code, again.read('output.txt')]).toEqual([0, 'counted 2\ncloud job: Storage reads: 2.\n']);
    expect([none.code, none.read('output.txt')]).toEqual([0, 'counted 1\ncloud job: Storage reads: 2.\n']);
  });
  it('answers part of a file as a part, which map tiles need', () => {
    expect(publicDataAnswer({ ContentLength: 5, ContentRange: 'bytes 0-4/9' })).toMatchObject({ status: 206, headers: { 'content-length': '5', 'content-range': 'bytes 0-4/9' } });
    expect(publicDataAnswer({ ContentLength: 9, ContentType: 'application/json' }).status).toBe(200);
  });
  it("sends a script's reads of the public address to the copy, and no others", () => {
    const script = `globalThis.fetch = async u => String(u?.url ?? u); await import(process.argv[1]); const f = globalThis.fetch; console.log(await f('${DEFAULT_R2_PUBLIC_URL}/atlas/x.json?v=2'), await f(new URL('${DEFAULT_R2_PUBLIC_URL}/y')), await f(new Request('${DEFAULT_R2_PUBLIC_URL}/z')), await f('https://example.com/a'))`;
    const run = (copy: string) => spawnSync('node', ['--input-type=module', '-e', script, resolve('scripts/ops/cloud-job-fetch.mjs')], { encoding: 'utf8', env: { ...process.env, ATLAS_CLOUD_DATA: copy, ATLAS_PUBLIC_DATA: DEFAULT_R2_PUBLIC_URL } }).stdout.trim();
    expect(run('http://127.0.0.1:1')).toBe('http://127.0.0.1:1/atlas/x.json?v=2 http://127.0.0.1:1/y http://127.0.0.1:1/z https://example.com/a');
    expect(run('')).toBe(`${DEFAULT_R2_PUBLIC_URL}/atlas/x.json?v=2 ${DEFAULT_R2_PUBLIC_URL}/y ${DEFAULT_R2_PUBLIC_URL}/z https://example.com/a`);
  });
});

describe('worker-check-tag.yml', () => {
  type Step = { name?: string; run?: string; env?: Record<string, string> };
  const wf = load(readFileSync('.github/workflows/worker-check-tag.yml', 'utf8')) as { jobs: Record<string, { if?: string; needs?: string[]; permissions?: Record<string, string>; steps: Step[] }> };
  it('runs a tag as a check or as a job, never both, and deletes the tag after either', () => {
    expect(wf.jobs.job.if).toBe("startsWith(github.ref_name, 'wcheck/job-')");
    expect(wf.jobs.check.if).toBe("${{ !startsWith(github.ref_name, 'wcheck/job-') }}");
    expect(wf.jobs['delete-tag'].needs).toEqual(['check', 'job']);
  });
  it("gives this repo's token only to the steps that read the tag, a dry run and earlier jobs' files, and lets it write nothing (CIV-7067)", () => {
    expect(wf.jobs.job.permissions).toEqual({ contents: 'read', actions: 'read' });
    expect(wf.jobs.job.steps.filter(s => JSON.stringify(s).includes('secrets.GITHUB_TOKEN')).map(s => s.name)).toEqual(["Read the tag's message", 'Read the dry runs it asked for (read-only)', 'Serve the public data (read-only)']);
  });
  it('gives the job itself no keys, and the two reading steps only the read-only ones', () => {
    const keyed = wf.jobs.job.steps.filter(s => JSON.stringify(s.env ?? {}).includes('secrets.R2_'));
    expect(keyed.map(s => s.name)).toEqual(['Read the feeds it asked for (read-only)', 'Serve the public data (read-only)']);
    for (const step of keyed) {
      expect(step.env?.R2_ACCESS_KEY_ID).toBe('${{ secrets.R2_RO_ACCESS_KEY_ID }}');
      expect(step.env?.R2_SECRET_ACCESS_KEY).toBe('${{ secrets.R2_RO_SECRET_ACCESS_KEY }}');
    }
  });
});

describe('a cloud job keeps each pack file it reads parts of (CIV-7608)', () => {
  it('answers only a part of a pack from the copy: every other read goes to R2 as before', () => {
    expect(packPart('atlas/releases/r1/mcp/agencies/stm/rows-1a.pack', 'bytes=10-21')).toEqual({ from: 10, to: 21 });
    expect(packPart('atlas/releases/r1/mcp/agencies/stm/rows-1a.pack', undefined)).toBeNull();
    expect(packPart('atlas/releases/r1/mcp/agencies/stm/rows-1a.pack', 'bytes=-20')).toBeNull();
    expect(packPart('atlas/releases/r1/atlas.pmtiles', 'bytes=10-21')).toBeNull();
  });

  it('gives a part the same answer R2 does, cut at the end of the file', () => {
    const whole = { size: 100, ContentType: 'application/octet-stream', ETag: '"e"' };
    const r2 = publicDataAnswer({ ContentLength: 12, ContentRange: 'bytes 10-21/100', ContentType: 'application/octet-stream', ETag: '"e"' });
    expect(keptPart(whole, { from: 10, to: 21 })).toEqual({ to: 21, answer: r2 });
    expect(keptPart(whole, { from: 90, to: 200 })?.answer.headers['content-range']).toBe('bytes 90-99/100');
    expect(keptPart(whole, { from: 100, to: 120 })).toBeNull();
  });

  // The real server, with a stand-in for the bucket: how many reads reach it, and the bytes each asker gets.
  it('serves many parts of a pack from one read, and a part of any other file from its own', { timeout: 60_000 }, async () => {
    const base = mkdtempSync(join(tmpdir(), 'cloud-job-data-')), port = 20_000 + (process.pid % 20_000);
    writeFileSync(join(base, 'env'), 'R2_ACCOUNT_ID=test\nR2_ACCESS_KEY_ID=test\nR2_SECRET_ACCESS_KEY=test\nR2_BUCKET_NAME=test\n');
    writeFileSync(join(base, 'bucket.mjs'), `
      import { createRequire } from 'node:module';
      import { Readable } from 'node:stream';
      const { S3Client } = createRequire(${JSON.stringify(resolve('package.json'))})('@aws-sdk/client-s3');
      const bytes = Buffer.from('héllo wörld, a pack of routes');
      const { createHash } = createRequire(import.meta.url)('node:crypto');
      let cut = true, version = '';
      const row = n => 'row ' + n + version, tag = text => '"' + createHash('md5').update(text).digest('hex') + '"', folder = 'atlas/releases/r1/mcp/';
      S3Client.prototype.send = async command => {
        const { Key, Range, Prefix } = command.input;
        if (Prefix) return { Contents: [{ Key: folder + 'manifest.json', ETag: tag('m'), LastModified: new Date(5) }, ...Array.from({ length: 60 }, (_, n) => ({ Key: folder + 'agencies/a/rows/' + n + '.json', ETag: tag(row(n)), LastModified: new Date(1) }))] };
        if (command.constructor.name === 'HeadObjectCommand') return { LastModified: new Date(5) };
        if (Key === 'atlas/release.json') return { Body: Object.assign(Readable.from(['{}']), { transformToString: async () => '{"releaseId":"r1"}' }) };
        if (Key === 'rewrite') version = ' rebuilt';
        const n = /rows\\/(\\d+)\\.json$/.exec(Key ?? '')?.[1];
        if (n) return { Body: Readable.from([row(n)]), ContentLength: row(n).length, ETag: tag(row(n)) };
        if (Key.startsWith('missing')) throw Object.assign(new Error('NoSuchKey'), { $metadata: { httpStatusCode: 404 } });
        const m = /^bytes=(\\d+)-(\\d+)$/.exec(Range ?? ''), body = m ? bytes.subarray(+m[1], +m[2] + 1) : bytes;
        const short = Key.startsWith('always-cut') || (Key.startsWith('cut') && cut); if (short && Key.startsWith('cut')) cut = false;
        return { Body: Readable.from([short ? body.subarray(0, 5) : body]), ContentLength: body.length, ContentRange: m ? 'bytes ' + m[1] + '-' + m[2] + '/' + bytes.length : undefined };
      };`);
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: base, NODE_ENV: 'test', ATLAS_ENV_FILE: join(base, 'env'), R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET_NAME: 'test' };
    const server = spawn(process.execPath, ['--import', 'tsx', '--import', join(base, 'bucket.mjs'), 'scripts/ops/cloud-job-data.ts', String(port)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      let said = '';
      await new Promise<void>((ready, failed) => {
        server.stdout.on('data', d => { said += d; if (said.includes('public data on')) ready(); });
        server.stderr.on('data', d => { said += d; });
        server.on('exit', () => failed(new Error(said)));
      });
      const at = `http://127.0.0.1:${port}/`, bytes = Buffer.from('héllo wörld, a pack of routes');
      const part = async (key: string, from: number, to: number) => {
        const r = await fetch(at + key, { headers: { Range: `bytes=${from}-${to}` } });
        return { status: r.status, range: r.headers.get('content-range'), body: Buffer.from(await r.arrayBuffer()).toString('hex') };
      };
      const right = (from: number, to: number) => ({ status: 206, range: `bytes ${from}-${to}/${bytes.length}`, body: bytes.subarray(from, to + 1).toString('hex') });
      const reads = async () => Number(/\d+/.exec((await (await fetch(at)).text()).replace('R2', ''))![0]);
      const spans = [[0, 4], [1, 2], [7, 12], [20, bytes.length - 1]];
      expect(await Promise.all(spans.map(([a, b]) => part('a/rows-1.pack', a, b)))).toEqual(spans.map(([a, b]) => right(a, b)));
      expect(await part('a/rows-1.pack', 3, 9)).toEqual(right(3, 9));
      expect(await reads()).toBe(1);
      expect(await part('a/map.pmtiles', 3, 9)).toEqual(right(3, 9));
      expect(await part('a/map.pmtiles', 3, 9)).toEqual(right(3, 9));
      expect(await reads()).toBe(3);
      expect((await part('missing/rows-1.pack', 0, 1)).status).toBe(404);
      // A download that stops short is asked for again, and never served.
      expect(await part('cut/rows-1.pack', 0, 9)).toEqual(right(0, 9));
      expect((await part('always-cut/rows-1.pack', 0, 9)).status).toBe(502);
      // CIV-7913: a small file asked for again is read once, unless the newest is asked for; one that breaks off never looks whole.
      const before = await reads();
      for (const headers of [{}, {}, { 'cache-control': 'no-cache' }]) expect(Buffer.from(await (await fetch(`${at}a/plain.txt`, { headers })).arrayBuffer())).toEqual(bytes);
      expect(await reads()).toBe(before + 2);
      await expect(fetch(`${at}always-cut/plain.txt`).then(r => r.text())).rejects.toThrow();
      // CIV-7613: a release's files, past the first listing (R2's real list and head answers), then rewritten under the job.
      const file = async (n: number) => { const r = await fetch(`${at}atlas/releases/r1/mcp/agencies/a/rows/${n}.json`); return [r.status, await r.text()]; };
      for (let n = 0; n < 40; n++) expect(await file(n)).toEqual([200, `row ${n}`]);
      expect(await (await fetch(at)).text()).toMatch(/and 1 listings\. What its scripts read themselves is on their own lines\. From earlier jobs' copy instead: 0 files\. Asked for again and answered from memory: 1 files\. The copy was not used for everything: earlier jobs' files not found \(NoneKept\)\. Reads that failed: 2 \(a file of kind 'other', WrongBytes; a file of kind 'other', [^)]+\)\.\n$/);
      expect((await fetch(`${at}lost`, { method: 'POST', body: 'atlas/hidden-one.json' })).status).toBe(204);
      const told = await (await fetch(at)).text();
      expect(told).toMatch(/Reads that failed: 3 .*the connection dropped/); expect(told).not.toContain('hidden-one');
      await fetch(`${at}rewrite`);
      expect((await file(41))[0]).toBe(409);
      expect(await (await fetch(at)).text()).toContain('STOPPED: ');
    } finally { server.kill(); }
  });
});
