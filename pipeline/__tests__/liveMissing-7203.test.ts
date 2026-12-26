import { describe, expect, it } from 'vitest';
import { evaluateRun, liveReleaseAgencies, releaseBaselineReader, summarizeArtifact } from '../releaseDiff.js';
import { RELEASE_POINTER_KEY, releaseMcpPrefix } from '../../shared/rules/paths.js';

const next = summarizeArtifact('{"features":[]}', null);
const run = (liveListed: ReadonlySet<string>) => evaluateRun({
  candidates: [{ slug: 'metroville', next }], getLive: async () => null, registry: [],
  todayYmd: '20261224', allowMissingLive: true, liveListed,
});
const bucket = (files: Record<string, string>) => async (key: string) => files[key] ?? null;
const pointer = JSON.stringify({ releaseId: 'release-a', agencyPrefix: 'atlas/releases/release-a/agencies' });

describe('a live file that cannot be read (CIV-7203)', () => {
  it('holds an agency the live release lists', async () => {
    const flags = await run(new Set(['metroville']));
    expect(flags.find(f => f.flag === 'live-missing')?.level).toBe('red');
    expect(flags.some(f => f.flag === 'added')).toBe(false);
  });

  it('still lets a new agency through as added', async () => {
    const flags = await run(new Set(['elsewhere']));
    expect(flags.find(f => f.flag === 'added')?.level).toBe('yellow');
    expect(flags.some(f => f.flag === 'live-missing')).toBe(false);
  });

  it('reads the list from the live release', async () => {
    const get = bucket({ [RELEASE_POINTER_KEY]: pointer, [`${releaseMcpPrefix('release-a')}/manifest.json`]: '{"agencies":["metroville"]}' });
    expect([...await liveReleaseAgencies(get)]).toEqual(['metroville']);
    expect((await liveReleaseAgencies(bucket({}))).size).toBe(0);
  });
});

// CIV-7311: a refresh and a rebuild compared a listed agency with the unpublished atlas/<slug>.json instead, and never held.
describe('a refresh or rebuild whose live file cannot be read (CIV-7311)', () => {
  const lines = (n: number) => JSON.stringify({
    type: 'FeatureCollection',
    features: Array.from({ length: n }, (_, i) => ({
      type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, i], [1, i]] },
      properties: { routeId: `r${i}`, routeShortName: `${i}`, directionId: 0, day: 'Weekday', headway: 10 },
    })),
  });
  const refresh = async (files: Record<string, string>) => {
    const get = bucket({ [RELEASE_POINTER_KEY]: pointer, [`${releaseMcpPrefix('release-a')}/manifest.json`]: '{"agencies":["metroville"]}', ...files });
    const slug = Object.keys(files)[0].match(/([a-z]+)\.json$/)![1];
    const flags = await evaluateRun({
      candidates: [{ slug, next: summarizeArtifact(lines(1), null) }], getLive: releaseBaselineReader(get), registry: [],
      todayYmd: '20261224', allowMissingLive: true, liveListed: await liveReleaseAgencies(get),
    });
    return flags.map(f => `${f.flag}:${f.level}`);
  };

  it('holds an agency the live release lists, whatever its unpublished copy says', async () => {
    expect(await refresh({ 'atlas/metroville.json': lines(1) })).toContain('live-missing:red');
  });

  it('still compares an agency the release does not have with its unpublished copy', async () => {
    const flags = await refresh({ 'atlas/newtown.json': lines(1) });
    expect(flags.filter(f => /live-missing|added|:red/.test(f))).toEqual([]);
  });
});
