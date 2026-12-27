import { mkdirSync, mkdtempSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_BETA_WORKER_ORIGIN, SITE_LIVE_WORKER_ORIGIN, SITE_TEST_ORIGIN } from '../../shared/rules/paths';
import worker from '../../workers/atlas-site-test/src/index';
import { checkVersion, publishWhenChecked, servingVersion, uploadedVersion, versionToAsk, workerName } from '../ops/publish-checked-site';

/**
 * CIV-7305: a build that fails its check is never public. The Worker and the check are the real ones; only Cloudflare (which version answers
 * which request) and wrangler are stand-ins.
 */
const OLD = '11111111-1111-4111-8111-111111111111', NEW = '22222222-2222-4222-8222-222222222222';
const FILES: Record<string, string> = { 'app.html': 'app', '404.html': 'missing', 'about/index.html': 'about', 'robots.txt': 'User-agent: *', 'assets/index-AbCdEf12.js': 'x' };
type Version = { sha: string; files: (path: string) => string | null; spoil?: (r: Response, path: string) => Response };
let dist: string;

const onDisk = (path: string) => { const f = join(dist, path); return existsSync(f) && statSync(f).isFile() ? readFileSync(f, 'utf8') : null; };
const good = (sha: string): Version => ({ sha, files: onDisk });

/** Cloudflare with one Worker: gives a request the version it names if that one is in the deployment, else one with visitors. */
function cloudflare(name: string, versions: Record<string, Version>, { ignoresNames = false } = {}) {
  let shares: (readonly [string, number])[] = [[OLD, 100]];
  const visitors: string[] = [];
  const history: string[] = [];
  vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (!url.host.startsWith(`${name}.`)) return new Response('{}', { status: 404 });
    const asked = /^([a-z-]+)="([^"]+)"$/.exec(request.headers.get('Cloudflare-Workers-Version-Overrides') ?? '');
    const named = !ignoresNames && asked?.[1] === name && shares.some(([id]) => id === asked[2]) ? asked[2] : null;
    const id = named ?? shares.find(([, percent]) => percent === 100)![0];
    if (!named) visitors.push(id);
    const version = versions[id];
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', version.sha);
    const env = {
      ASSETS: { fetch: async (r: Request) => { const body = version.files(new URL(r.url).pathname.slice(1)); return new Response(body ?? 'no', { status: body === null ? 404 : 200 }); } },
      ATLAS_DATA: { get: async () => ({ size: 2, httpEtag: '"e"', body: '{}', writeHttpMetadata: () => {} }) },
      CF_VERSION_METADATA: { id },
    } as unknown as Parameters<typeof worker.fetch>[1];
    // The functions' own work isn't what is checked here, and the pictures take seconds to draw.
    const drawn = /^\/api\/share-image/.test(url.pathname) || (url.pathname === '/' && url.search !== '');
    const res = await worker.fetch(drawn ? new Request(`${url.origin}/api/version`, request) : request, env);
    return version.spoil?.(res, url.pathname) ?? res;
  });
  const said: string[] = [];
  const steps = (origin: string, sha: string) => ({
    serving: async () => servingVersion(`wrangler says\n${JSON.stringify({ versions: shares.map(([version_id, percentage]) => ({ version_id, percentage })) })}`),
    upload: async () => NEW,
    share: async (next: typeof shares) => { shares = next; history.push(next.map(([id, p]) => `${id === OLD ? 'old' : 'new'} ${p}`).join(' + ')); },
    check: (id: string, how: 'by name' | 'as a visitor') => checkVersion(origin, dist, sha, versionToAsk(name, id, how), line => said.push(line), 0),
    say: (line: string) => { said.push(line); },
  });
  return { steps, history, said, visitors, serving: () => shares };
}

beforeEach(() => {
  dist = mkdtempSync(join(tmpdir(), 'publish-'));
  for (const [path, text] of Object.entries(FILES)) { mkdirSync(dirname(join(dist, path)), { recursive: true }); writeFileSync(join(dist, path), text); }
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); rmSync(dist, { recursive: true, force: true }); });

describe('a new build of the site is public only after its check (CIV-7305)', () => {
  const copies = [['atlas-site-test', SITE_TEST_ORIGIN], ['atlas-site-beta', SITE_BETA_WORKER_ORIGIN], ['atlas-site-live', SITE_LIVE_WORKER_ORIGIN]] as const;

  it.each(copies)('%s: a good build is checked with no visitor on it, then made public and checked again', async (name, origin) => {
    const cf = cloudflare(name, { [OLD]: good('old'), [NEW]: good('new') });
    await expect(publishWhenChecked(cf.steps(origin, 'new')), cf.said.join('\n')).resolves.toBe(NEW);
    expect(cf.history).toEqual(['old 100 + new 0', 'new 100']);
    expect(cf.said.filter(l => l.startsWith('MISS'))).toEqual([]);
  });

  const broken: [string, Partial<Version>, RegExp][] = [
    ['the home page is missing', { files: p => (p === 'app.html' ? null : onDisk(p)) }, /answers are wrong/],
    ['a code file is missing', { files: p => (p.startsWith('assets/') ? null : onDisk(p)) }, /answers are wrong/],
    ['it crashes on every page', { spoil: () => new Response('error', { status: 500, headers: { 'X-Atlas-Version': NEW } }) }, /answers are wrong/],
    ['it lost noindex', { spoil: r => { r.headers.delete('X-Robots-Tag'); return r; } }, /answers are wrong/],
    ["the map data doesn't load", { spoil: (r, p) => (p.startsWith('/atlas-data/') ? new Response('no', { status: 404, headers: r.headers }) : r) }, /answers are wrong/],
    ['it is another commit', { sha: 'other' }, /answers are wrong/],
  ];
  describe.each(copies)('%s', (name, origin) => {
    it.each(broken)('a build broken on purpose is never public: %s', async (_what, fault, why) => {
      const cf = cloudflare(name, { [OLD]: good('old'), [NEW]: { ...good('new'), ...fault } });
      const failed = await publishWhenChecked(cf.steps(origin, 'new')).then(() => null, (e: Error) => e.message);
      expect(failed).toMatch(why);
      expect(failed).toMatch(/was never public/);
      expect(cf.history).toEqual(['old 100 + new 0', 'old 100']);
      expect(cf.visitors.filter(id => id === NEW)).toEqual([]);
      expect(cf.said.some(l => l.startsWith('MISS'))).toBe(true);
    });
  });

  it("fails when Cloudflare ignores the version's name and the old one answers, however good those answers are", async () => {
    const cf = cloudflare('atlas-site-live', { [OLD]: good('new'), [NEW]: good('new') }, { ignoresNames: true });
    await expect(publishWhenChecked(cf.steps(SITE_LIVE_WORKER_ORIGIN, 'new'))).rejects.toThrow(`version ${OLD} answered, not ${NEW}`);
    expect(cf.history).toEqual(['old 100 + new 0', 'old 100']);
  });

  it('fails on a build from before this check, which never says its version', async () => {
    const cf = cloudflare('atlas-site-live', { [OLD]: good('old'), [NEW]: { ...good('new'), spoil: r => { r.headers.delete('X-Atlas-Version'); return r; } } });
    await expect(publishWhenChecked(cf.steps(SITE_LIVE_WORKER_ORIGIN, 'new'))).rejects.toThrow('version (not said) answered');
  });

  it('puts the old version back when the new one passes by name but fails once it is public', async () => {
    const versions = { [OLD]: good('old'), [NEW]: good('new') };
    const cf = cloudflare('atlas-site-live', versions);
    const steps = cf.steps(SITE_LIVE_WORKER_ORIGIN, 'new');
    const check = steps.check;
    steps.check = (id, how) => { if (how === 'as a visitor') versions[NEW] = { ...good('new'), files: () => null }; return check(id, how); };
    await expect(publishWhenChecked(steps)).rejects.toThrow(/was public for a moment and failed there/);
    expect(cf.history).toEqual(['old 100 + new 0', 'new 100', 'old 100']);
  });

  it('says so plainly when putting the old version back fails too', async () => {
    const cf = cloudflare('atlas-site-live', { [OLD]: good('old'), [NEW]: { ...good('new'), files: () => null } });
    const steps = cf.steps(SITE_LIVE_WORKER_ORIGIN, 'new');
    let n = 0;
    const share = steps.share;
    steps.share = async next => { if (n++) throw new Error('Cloudflare said no'); return share(next); };
    await expect(publishWhenChecked(steps)).rejects.toThrow(new RegExp(`ALSO FAILED \\(Cloudflare said no\\).*should be ${OLD}`, 's'));
  });

  it('changes nothing when no single version is serving, or the upload gives no version', async () => {
    expect(() => servingVersion(JSON.stringify({ versions: [{ version_id: OLD, percentage: 50 }, { version_id: NEW, percentage: 50 }] }))).toThrow(/nothing to go back to/);
    expect(servingVersion(JSON.stringify({ versions: [{ version_id: OLD, percentage: 100 }, { version_id: NEW, percentage: 0 }] }))).toBe(OLD);
    expect(uploadedVersion(`{"type":"wrangler-session"}\n{"type":"version-upload","version_id":"${NEW}"}\n`)).toBe(NEW);
    expect(() => uploadedVersion('{"type":"wrangler-session"}\n')).toThrow(/no version/);
  });

  it("each copy's settings let the Worker say its version, and name the Worker the check asks for", () => {
    for (const [file, name] of [['wrangler.jsonc', 'atlas-site-test'], ['wrangler.beta.jsonc', 'atlas-site-beta'], ['wrangler.live.jsonc', 'atlas-site-live']]) {
      const text = readFileSync(`workers/atlas-site-test/${file}`, 'utf8');
      expect(workerName(text)).toBe(name);
      expect(text).toContain('"version_metadata": { "binding": "CF_VERSION_METADATA" }');
    }
  });
});
