import { describe, expect, it } from 'vitest';
import worker, { readRange } from './index';
import { SITE_TEST_DATA_PATH, SITE_TEST_ORIGIN } from '../../../shared/rules/paths';

// CIV-6007: the test copy of the site passes the map data through, read only.
const FILE = '0123456789';
const asked: string[] = [];
const bucket = {
  get: async (key: string, options?: { range?: { offset?: number; length?: number; suffix?: number } }) => {
    asked.push(key);
    if (key !== 'atlas/a b.pmtiles') return null;
    const r = options?.range;
    if (r?.offset !== undefined && r.offset >= FILE.length) throw new Error('range');
    const start = r?.suffix !== undefined ? FILE.length - r.suffix : r?.offset ?? 0;
    const body = FILE.slice(start, r?.length === undefined ? undefined : start + r.length);
    return { body, size: FILE.length, httpEtag: '"e1"', writeHttpMetadata: (h: Headers) => h.set('Content-Type', 'application/octet-stream') };
  },
};
const env = { ASSETS: { fetch: async () => new Response('page') }, ATLAS_DATA: bucket } as unknown as Parameters<typeof worker.fetch>[1];
const ask = (path: string, init?: RequestInit) => worker.fetch(new Request(`${SITE_TEST_ORIGIN}${path}`, init), env);
const FILE_PATH = `${SITE_TEST_DATA_PATH}/atlas/a%20b.pmtiles`;

describe('the Cloudflare test copy (CIV-6007)', () => {
  it('passes a whole data file through, kept out of search engines', async () => {
    const res = await ask(FILE_PATH);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(FILE);
    expect(res.headers.get('ETag')).toBe('"e1"');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('answers the part-file requests map tiles are read with', async () => {
    for (const [range, body, contentRange] of [
      ['bytes=2-4', '234', 'bytes 2-4/10'], ['bytes=7-', '789', 'bytes 7-9/10'], ['bytes=-2', '89', 'bytes 8-9/10'], ['bytes=8-50', '89', 'bytes 8-9/10'],
    ]) {
      const res = await ask(FILE_PATH, { headers: { Range: range } });
      expect([res.status, await res.text(), res.headers.get('Content-Range')]).toEqual([206, body, contentRange]);
    }
    expect((await ask(FILE_PATH, { headers: { Range: 'bytes=99-' } })).status).toBe(416);
    expect(readRange('bytes=5-2')).toBeNull();
    expect(readRange(null)).toBeNull();
  });

  it('answers 404 for a missing file and refuses writes', async () => {
    expect((await ask(`${SITE_TEST_DATA_PATH}/atlas/none.json`)).status).toBe(404);
    asked.length = 0;
    expect((await ask(FILE_PATH, { method: 'PUT', body: 'x' })).status).toBe(405);
    expect(asked).toEqual([]);
  });

  it('hands every other address to the static pages', async () => {
    expect(await (await ask('/about')).text()).toBe('page');
  });
});
