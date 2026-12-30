import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicBucketGetter } from '../../pipeline/releaseDiff';
import { readStops } from '../feeds/backfill-cities';

// CIV-7837: the map update's city lists were read through the public address, which refuses GitHub's machines (403). Each refusal was
// counted as "no stops" and the step passed, so 19 agencies with a stops file never got a list.
describe('the stops a city list is made from (CIV-7837)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are the file, or none only when there is no file', async () => {
    const asked: string[] = [];
    const get = (text: string | null) => async (key: string) => { asked.push(key); return text; };
    expect(await readStops('roswell', get('{"a":{"lat":1,"lon":2}}'))).toEqual([{ lat: 1, lon: 2 }]);
    expect(await readStops('roswell', get(null))).toEqual([]);
    expect(asked).toEqual(['atlas/roswell-stops.json', 'atlas/roswell-stops.json']);
  });

  it('are never taken as none when the read is refused or the file is damaged', async () => {
    await expect(readStops('roswell', async () => { throw new Error('Access Denied'); })).rejects.toThrow('Access Denied');
    await expect(readStops('roswell', async () => '<html>')).rejects.toThrow();
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    await expect(readStops('roswell', publicBucketGetter('http://storage'))).rejects.toThrow('403');
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    expect(await readStops('roswell', publicBucketGetter('http://storage'))).toEqual([]);
  });

  it('come from storage in the map update, with the keys that can only read', () => {
    const step = readFileSync('.github/workflows/refresh-feeds.yml', 'utf8').split('- name: ').find(s => s.startsWith('Fill missing agency city lists'))!;
    expect(step).toContain('R2_ACCESS_KEY_ID: ${{ secrets.R2_RO_ACCESS_KEY_ID }}');
    expect(step).toContain('R2_SECRET_ACCESS_KEY: ${{ secrets.R2_RO_SECRET_ACCESS_KEY }}');
    expect(readFileSync('scripts/feeds/backfill-cities.ts', 'utf8')).toContain('process.env.R2_ACCESS_KEY_ID ? r2Get : publicBucketGetter');
  });
});
