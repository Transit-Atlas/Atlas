// CIV-7778: Node scripts on the Mac read a release's agency files from the dev server's kept folder. Each case runs a real script
// with the hook, over a stand-in for storage.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/config';
import { releaseFileStore } from '../devReleaseFiles';

const HOOK = resolve('scripts/ops/release-file-fetch.mjs'), KEY = 'atlas/releases/release-a1/agencies/ttc.json', URL_OF = (key: string) => `${DEFAULT_R2_PUBLIC_URL}/${key}`;
const etagOf = (text: string) => `"${createHash('md5').update(text).digest('hex')}"`;

/** Runs a script that asks for each address in turn; gives what it got and what storage was asked. */
function run(root: string, asks: Array<[key: string, init?: object]>, over: { name?: string; etag?: string; folder?: string; loose?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'script-')), script = join(dir, over.folder ?? 'tmp', over.name ?? 'sweep.mjs'), storage = join(dir, 'storage.mjs');
  mkdirSync(dirname(script), { recursive: true });
  if (!over.loose) mkdirSync(join(dir, '.git')); // a checkout, itself under /tmp in the cloud
  writeFileSync(storage, `
    import { createHash } from 'node:crypto';
    globalThis.asked = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input), body = 'file ' + url.split('/').pop().split('?')[0];
      globalThis.asked.push(url.split('.fyi/')[1]);
      if (url.includes('none')) return new Response('', { status: 404 });
      return new Response(body, { headers: { etag: ${JSON.stringify(over.etag ?? null)} ?? '"' + createHash('md5').update(body).digest('hex') + '"' } });
    };`);
  writeFileSync(script, `
    const got = [];
    for (const [url, init] of ${JSON.stringify(asks.map(([key, init]) => [URL_OF(key), init]))}) { const r = await fetch(url, init); got.push([r.status, await r.text()]); }
    console.log(JSON.stringify({ got, asked: globalThis.asked }));`);
  const done = spawnSync(process.execPath, ['--import', storage, '--import', HOOK, script], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, ATLAS_RELEASE_FILES: root } as unknown as NodeJS.ProcessEnv });
  expect(done.status, done.stderr).toBe(0);
  return { ...JSON.parse(done.stdout) as { got: Array<[number, string]>; asked: string[] }, said: done.stderr };
}
const folder = () => mkdtempSync(join(tmpdir(), 'kept-'));

describe('release files for scripts on the Mac (CIV-7778)', () => {
  it('reads each agency file from storage once, for this script and the next', () => {
    const root = folder(), right = [200, 'file ttc.json'];
    const one = run(root, [[KEY], [`${KEY}?v=release-a1`]]), two = run(root, [[KEY]]);
    expect([one.got, one.asked]).toEqual([[right, right], [KEY]]);
    expect([two.got, two.asked]).toEqual([[right], []]);
    expect(two.said).toContain("1 agency files came from this Mac's copy, not storage");
  });

  it('shares one folder with the dev server, both ways', async () => {
    const root = folder(), fetchFile = vi.fn(async () => new Response('from the server', { headers: { etag: etagOf('from the server') } }));
    const store = releaseFileStore({ root, target: 'http://storage', fetchFile: fetchFile as unknown as typeof fetch, room: () => 1e12 });
    run(root, [[KEY]]);
    const kept = store.kept(KEY);
    expect(kept && readFileSync(kept.file, 'utf8')).toBe('file ttc.json');
    const other = KEY.replace('ttc', 'stm');
    await store.file(other, 'release-a1');
    expect(run(root, [[other]])).toMatchObject({ got: [[200, 'from the server']], asked: [] });
  });

  it('always asks storage for the live pointer, a file rewritten under its name, a part of a file, and a missing one', () => {
    const root = folder(), asks: Array<[string, object?]> = [['atlas/release.json'], ['atlas/ttc-timetable.json'], ['atlas/releases/release-a1/mcp/manifest.json'], ['atlas/releases/release-a1/atlas.pmtiles'],
      [KEY, { headers: { Range: 'bytes=0-3' } }], [KEY, { method: 'HEAD' }], [KEY.replace('ttc', 'none')]];
    const twice = run(root, [...asks, ...asks]);
    expect(twice.asked).toHaveLength(asks.length * 2);
    expect(existsSync(join(root, 'atlas'))).toBe(false);
  });

  it('is for throwaway scripts alone: whatever checks or publishes a release reads storage', () => {
    const root = folder();
    run(root, [[KEY]]);
    expect(run(root, [[KEY]], { folder: 'tmp/civ-1', loose: true }).asked).toEqual([]);
    // CIV-7771: and for one saved for a later chat, though not a check saved there.
    expect(run(root, [[KEY]], { folder: '_keep/handoff/civ-1', loose: true }).asked).toEqual([]);
    expect(run(root, [[KEY]], { folder: '_keep/handoff/civ-1', loose: true, name: 'verify-release.mjs' }).asked).toEqual([KEY]);
    for (const from of ['scripts/live', 'scripts/ops', 'scripts/audit', 'pipeline', 'mcp/gate', '_keep/civ-1', 'tmp/node_modules/x']) expect(run(root, [[KEY]], { folder: from }).asked, from).toEqual([KEY]);
    for (const name of ['live-check.mjs', 'verify-pmtiles-remote.mjs', 'publish-data-release.mjs', 'uptime-check.mjs']) expect(run(root, [[KEY]], { name }).asked, name).toEqual([KEY]);
    expect(run('off', [[KEY]]).asked).toEqual([KEY]);
  });

  it("keeps a request's own time limit while another script line is still waiting for the same file", () => {
    const dir = folder(), script = join(dir, 'tmp/slow.mjs'), storage = join(dir, 'storage.mjs');
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(storage, `
      globalThis.asked = 0;
      globalThis.fetch = (url, init) => new Promise((ok, no) => {
        globalThis.asked++;
        const late = setTimeout(() => ok(new Response('late')), 4000);
        init?.signal?.addEventListener('abort', () => { clearTimeout(late); no(init.signal.reason); });
      });`);
    writeFileSync(script, `
      const began = Date.now(), url = '${URL_OF(KEY)}', first = fetch(url);
      const stopped = await fetch(url, { signal: AbortSignal.timeout(100) }).catch(error => error.name);
      console.log(JSON.stringify({ stopped, soon: Date.now() - began < 2000, asked: globalThis.asked, first: await (await first).text() }));`);
    const done = spawnSync(process.execPath, ['--import', storage, '--import', HOOK, script], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, ATLAS_RELEASE_FILES: join(dir, 'kept') } as unknown as NodeJS.ProcessEnv });
    expect(JSON.parse(done.stdout), done.stderr).toEqual({ stopped: 'TimeoutError', soon: true, asked: 2, first: 'late' });
  });

  it("never uses bytes that aren't what storage gave the ETag of", () => {
    const root = folder();
    expect(run(root, [[KEY], [KEY]], { etag: '"abc-2"' }).asked).toEqual([KEY, KEY]);
    expect(run(folder(), [[KEY], [KEY]], { etag: `W/${etagOf('file ttc.json')}` }).asked).toEqual([KEY]); // sent compressed: weak, and right
    expect(run(folder(), [[KEY], [KEY]], { etag: `W/${etagOf('another file')}` }).asked).toEqual([KEY, KEY]);
    run(root, [[KEY]]);
    writeFileSync(join(root, KEY), 'file xxx.json');
    expect(run(root, [[KEY]])).toMatchObject({ got: [[200, 'file ttc.json']], asked: [KEY] });
  });
});
