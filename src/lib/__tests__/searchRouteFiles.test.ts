import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../dataRelease', () => ({
  resolveDataRelease: async () => ({ agencyPrefix: 'atlas/releases/release-a/agencies' }),
  dataReleaseAssetUrl: (_release: unknown, key: string) => `https://data.test/${key}`,
}));

const route = (short: string, long: string) => [0, short, short, long, 3, 43, -79];
const whole = { v: 1, agencies: ['ttc'], routes: [route('504', 'King'), route('7', 'Bathurst')] };
const king = { v: 1, agencies: ['ttc'], routes: [route('504', 'King')] };
let files: Record<string, unknown>;
let asked: string[];

describe('loadSearchRoutes (CIV-6264)', () => {
  beforeEach(() => {
    vi.resetModules();
    asked = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const name = Object.keys(files).find(k => url.endsWith(k));
      asked.push(url);
      return name ? { ok: true, json: async () => files[name] } : { ok: false };
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const load = async (q: string) => (await import('../searchIndex')).loadSearchRoutes(q);

  it('reads only the split the search can match', async () => {
    files = { '/search/index.json': { v: 1, pages: {}, routes: { ki: 'aaa' } }, '/routes/aaa.json': king, '/search/routes.json': whole };
    expect(await load('king')).toEqual(king);
    expect(asked.some(u => u.endsWith('/search/routes.json'))).toBe(false);
  });

  it('downloads nothing for letters no route has', async () => {
    files = { '/search/index.json': { v: 1, pages: {}, routes: { ki: 'aaa' } }, '/search/routes.json': whole };
    expect(await load('zz')).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it.each([
    ['a split is missing', { v: 1, pages: {}, routes: { ki: 'gone' } }],
    ['the release has no splits', { v: 1, pages: {} }],
  ])('reads the whole file where %s', async (_why, index) => {
    files = { '/search/index.json': index, '/search/routes.json': whole };
    expect(await load('king')).toEqual(whole);
  });
});
