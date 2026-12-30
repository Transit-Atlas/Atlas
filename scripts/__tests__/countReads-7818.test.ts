import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BETA_R2_PUBLIC_URL, DEFAULT_R2_PUBLIC_URL } from '../../shared/rules/paths';
import { billed, endLine, fromCopy, kindOf, readers, stepShell } from '../../shared/count-reads.mjs';

const ACCOUNT = 'acct.r2.cloudflarestorage.com';

describe('counting a script\'s storage reads (CIV-7818)', () => {
  it('counts what storage bills, by bucket, in either address form', () => {
    expect(billed('GET', `atlas.${ACCOUNT}`, '/atlas/releases/r1/agencies/x.json?x-id=GetObject')).toEqual({ bucket: 'atlas', op: 'read', kind: 'agency files' });
    expect(billed('GET', ACCOUNT, '/atlas-archive/made-up/20271231.zip')).toEqual({ bucket: 'atlas-archive', op: 'read', kind: 'timetable zips' });
    expect(billed('HEAD', `atlas.${ACCOUNT}:443`, '/atlas/release.json')).toMatchObject({ op: 'read' }); // asking only for a size is a paid read
    expect(billed('GET', `atlas.${ACCOUNT}`, '/?list-type=2&prefix=atlas%2F')).toMatchObject({ bucket: 'atlas', op: 'list' });
    expect(billed('GET', ACCOUNT, '/atlas?list-type=2')).toMatchObject({ bucket: 'atlas', op: 'list' });
    expect(billed('PUT', `atlas.${ACCOUNT}`, '/atlas/x.json')).toMatchObject({ op: 'write' });
    // Main and beta, from the file that defines both.
    for (const url of [DEFAULT_R2_PUBLIC_URL, DEFAULT_BETA_R2_PUBLIC_URL]) expect(billed('GET', new URL(url).host, '/atlas/releases/r1/atlas.pmtiles')).toEqual({ bucket: 'public address', op: 'read', kind: 'map tiles' });
  });

  it('leaves out what is free or not ours', () => {
    expect(billed('DELETE', `atlas.${ACCOUNT}`, '/atlas/x.json')).toBeNull();
    expect(billed('POST', `atlas.${ACCOUNT}`, '/?delete')).toBeNull();
    expect(billed('GET', 'example.com', '/atlas/x.json')).toBeNull();
    // An odd address, on any site, never throws: that would stop the script being counted.
    for (const path of ['//', '//a:b.zip', '/%', 'x y', '*']) for (const host of ['example.com', `atlas.${ACCOUNT}`]) expect(() => billed('GET', host, path)).not.toThrow();
    expect(fromCopy(['CF-Cache-Status', 'HIT'].map(s => Buffer.from(s)))).toBe(true);
    expect(fromCopy(['cf-cache-status', 'DYNAMIC'].map(s => Buffer.from(s)))).toBe(false);
  });

  it('names a kind of file, never the file', () => {
    expect(['atlas/releases/r/mcp/agencies/made-up/stops.json', 'atlas/made-up-timetable.json', 'atlas/history/made-up/a.json', 'atlas/release.json', 'atlas/made-up-stops.json', 'data/made-up.txt'].map(kindOf)).toEqual(['MCP files', 'timetables', 'History', 'release pointer', 'working copies', 'other']);
  });

  it("adds up a day's readers, largest first, past a broken line", () => {
    const line = (script: string, n: number, at = '2026-12-28T10:00:00Z') => JSON.stringify({ at, script, dir: 'w', counts: [{ bucket: 'atlas', op: 'read', kind: 'other', n }] });
    expect(readers([line('a.ts', 2), 'not json', line('b.ts', 9), line('a.ts', 3), line('a.ts', 50, '2026-12-27T10:00:00Z')], '2026-12-28').map(r => [r.script, r.read])).toEqual([['b.ts', 9], ['a.ts', 5]]);
  });

  it('says at the end what a run read, by kind, and nothing for a run that read nothing', () => {
    expect(endLine('a.ts', { read: 1200, write: 2, list: 0 }, { other: 200, 'agency files': 1000 })).toBe('Storage reads by a.ts: 1,200 (agency files 1,000, other 200); 2 writes, 0 lists');
    expect(endLine('a.ts', { read: 0, write: 0, list: 0 }, {})).toBeNull();
  });

  it('finds the step whose log it belongs in, past a script that sends its output elsewhere', () => {
    const table: Record<number, { name: string; parent: number }> = { 90: { name: 'node', parent: 80 }, 80: { name: 'sh', parent: 70 }, 70: { name: 'npm exec (tsx)', parent: 60 }, 60: { name: 'bash', parent: 50 }, 50: { name: 'Runner.Worker', parent: 40 }, 40: { name: 'Runner.Listener', parent: 1 }, 1: { name: 'init', parent: 0 } };
    expect(stepShell(90, pid => table[pid])).toBe(60);
    expect(stepShell(90, pid => (pid === 50 ? { name: 'launchd', parent: 1 } : table[pid]))).toBeNull(); // not in a job
  });

  // Code the hosted Workers bundle too, where nothing may start with the module: its callers on Node import the counter.
  const IN_WORKERS: Record<string, string> = {
    'shared/r2ReadClient.ts': 'its callers on Node: live-fetch-archive, live-trip-record, r2-inventory, and privateBucket\'s',
    'local-api/privateBucket.ts': 'the dev server loads scripts/devReleaseFiles.ts, which imports it, and the local MCP server currentRelease.ts',
    'shared/liveArchive.ts': 'its callers on Node: live-fetch-archive, live-trip-record',
    'mcp/liveNowData.ts': 'the local MCP server loads currentRelease.ts, which imports it',
    'mcp/liveData.ts': 'as liveNowData',
    'mcp/onDemandTools.ts': 'as liveNowData',
  };
  const readsStorage = (s: string) => /\br2ReadClient\(|\bliveArchiveClient\(|new S3Client\(/.test(s) || (/R2_PUBLIC_URL|r2PublicUrl|mcpReleaseBase|data\.transitatlas/.test(s) && /\bfetch\(|fetchFile|getText\(|\bPMTiles\(/.test(s));
  const uncounted = (path: string, s: string) => readsStorage(s) && !/count-reads\.mjs|\/r2(\.js)?'|\/currentRelease(\.js)?'/.test(s) && !(path in IN_WORKERS);

  it('is loaded by every script that reads storage, however it is started', () => {
    const files = execFileSync('git', ['ls-files', '.github/scripts', 'pipeline', 'scripts', 'mcp', 'local-api', 'shared'], { encoding: 'utf8' }).split('\n').filter(f => /\.(ts|mts|mjs)$/.test(f) && !/__tests__|\.test\.|\.d\.ts$/.test(f));
    expect(files.filter(f => uncounted(f, readFileSync(f, 'utf8'))), "Add `import '…/shared/count-reads.mjs';` to these").toEqual([]);
    expect(uncounted('scripts/made-up.ts', 'await fetch(`${DEFAULT_R2_PUBLIC_URL}/atlas/release.json`)')).toBe(true); // a new one is caught
  });

  it('comes along when a workflow puts today\'s script on an older commit', () => {
    for (const file of readdirSync('.github/workflows')) for (const line of readFileSync(join('.github/workflows', file), 'utf8').split('\n')) {
      const brought = /git checkout .*_SHA" -- (.*)$/.exec(line)?.[1].split(' ').filter(f => /\.\w+$/.test(f)) ?? [];
      if (brought.some(f => readFileSync(f, 'utf8').includes('count-reads.mjs'))) expect(brought, file).toContain('shared/count-reads.mjs');
    }
  });

  // The dev server's own files aren't run by themselves; scripts/devReleaseFiles.ts counts for them.
  it('is loaded by a script that reads storage through another file', () => {
    const files = execFileSync('git', ['ls-files', '.github/scripts', 'pipeline', 'scripts', 'mcp', 'local-api', 'shared', 'api', 'workers', 'src'], { encoding: 'utf8' }).split('\n').filter(f => /\.(tsx?|mts|m?js)$/.test(f) && !/__tests__|\.test\.|\.d\.ts$/.test(f));
    const code = new Map(files.map(f => [f, readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')]));
    const fileOf = (from: string, to: string) => { const b = posix.join(posix.dirname(from), to); return [b, b.replace(/\.js$/, '.ts'), `${b}.ts`, `${b}.tsx`, `${b}.mjs`, `${b}/index.ts`].find(f => code.has(f)); };
    const linked = (re: RegExp) => new Map([...code].map(([f, s]) => [f, [...s.matchAll(re)].map(m => fileOf(f, m[1])).filter(d => d !== undefined)]));
    const atStart = linked(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/g), later = linked(/import\(\s*['"](\.[^'"]+)['"]/g);
    const names = /get(?:Agency|Release)\w*Url\(|R2_PUBLIC_URL|data\.transitatlas\.fyi|r2\.dev/, asks = /\bfetch\(|fetchFile|getText\(|\bPMTiles\(|client-s3/;
    // What a file loads at its start, then each part it loads only when needed, which may bring the counter with it.
    const uncountedIn = (f: string, seen = new Set<string>()): boolean => {
      if (seen.has(f)) return false;
      seen.add(f);
      const all = new Set([f]);
      for (const x of all) for (const d of atStart.get(x) ?? []) all.add(d);
      if (all.has('shared/count-reads.mjs')) return false;
      // The two files that define the address don't make a script a reader.
      if ([...all].some(x => asks.test(code.get(x)!)) && [...all].some(x => !/^shared\/(config|rules\/paths)\.ts$/.test(x) && names.test(code.get(x)!))) return true;
      return [...all].some(x => later.get(x)!.some(d => uncountedIn(d, seen)));
    };
    const missed = files.filter(f => /^(\.github|pipeline|scripts|mcp|local-api)\//.test(f) && /process\.argv|\bcliArg\(/.test(code.get(f)!) && uncountedIn(f));
    expect(missed, "Add `import '…/shared/count-reads.mjs';` to these").toEqual([]);
  });

  it('never reaches a hosted Worker, where a module may not start anything', async () => {
    const { build } = await import('esbuild');
    for (const w of ['atlas-site-test', 'atlas-live-read', 'atlas-mcp', 'daily-deploy-cron', 'gtfs-rt-archiver']) {
      const { metafile } = await build({ entryPoints: [`workers/${w}/src/index.ts`], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', logLevel: 'silent', packages: 'external', external: ['cloudflare:*'], loader: { '.html': 'text', '.md': 'text' } });
      expect(Object.keys(metafile.inputs).filter(f => f.includes('count-reads')), w).toEqual([]);
    }
  }, 60_000);

  it('counts a real script that knows nothing of it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'count-reads-'));
    try {
      const script = join(dir, 'made-up.mjs'), log = join(dir, 'reads.jsonl');
      // Nothing leaves the machine: the storage address is looked up as this machine, where a small server answers. (A lookup that
      // fails isn't enough: newer Node says a request has started only once it has a connection.)
      writeFileSync(script, `import http from 'node:http';
const server = http.createServer((q, a) => a.end('{}')).listen(0, '127.0.0.1', () => {
  const r = http.request({ host: 'atlas.${ACCOUNT}', port: server.address().port, path: '/atlas/release.json', lookup: (h, o, cb) => (o.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4)) });
  r.on('response', a => a.resume().on('end', () => { server.closeAllConnections(); server.close(); })); r.end();
});\n`);
      execFileSync('node', [script], { env: { ...process.env, VITEST: '', GITHUB_ACTIONS: '' /* its made-up read stays out of this job's log */, ATLAS_READS_LOG: log, NODE_OPTIONS: `--import=file://${resolve('shared/count-reads.mjs')}` }, stdio: 'pipe' });
      expect(JSON.parse(readFileSync(log, 'utf8'))).toMatchObject({ script: 'made-up.mjs', counts: [{ bucket: 'atlas', op: 'read', n: 1 }] });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
