import { describe, expect, it } from 'vitest';
import { evaluateRun, liveReleaseAgencies, summarizeArtifact } from '../releaseDiff.js';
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
