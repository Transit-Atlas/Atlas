import { describe, expect, it } from 'vitest';
import { mcpReuseGroup, otherReleaseMcpBase, splitPaths, urlReader } from '../mcpSplitStore';

const base = 'https://data.example/atlas/releases/release-n/mcp';
const files: Record<string, unknown> = {
  'release-n/mcp/manifest.json': { releaseId: 'release-n', builtAt: 'x', agencies: ['ttc'], reuse: { 'agencies/ttc': 'release-h', 'history/ttc': 'release-h' } },
  'release-n/mcp/catalog.json': ['n'],
  'release-h/mcp/agencies/ttc/stops.json': ['from h'],
  'release-h/mcp/history/ttc/0.json': { h: 1 },
  'release-n/mcp/agencies/yrt/stops.json': ['from n'],
};
const fake = (log: string[]) => (async (url: string) => {
  const key = decodeURIComponent(String(url).replace('https://data.example/atlas/releases/', ''));
  log.push(key);
  return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
}) as typeof fetch;

describe('readers follow a release manifest\'s reuse (CIV-6370)', () => {
  it('groups: an agency folder, a history folder, a rank labels file; release-wide files have none', () => {
    expect(mcpReuseGroup(splitPaths.rows('ttc', 'Weekday', 'id:1'))).toBe('agencies/ttc');
    expect(mcpReuseGroup(splitPaths.historyRoute('ttc', 3))).toBe('history/ttc');
    expect(mcpReuseGroup(splitPaths.rankLabels('ttc'))).toBe('rank/labels/ttc.json');
    for (const p of [splitPaths.manifest, splitPaths.catalog, splitPaths.historyYears, splitPaths.rankAgencies, splitPaths.rankWaits('Weekday'), splitPaths.places]) expect(mcpReuseGroup(p)).toBeNull();
    expect(otherReleaseMcpBase(`${base}/`, 'release-h')).toBe('https://data.example/atlas/releases/release-h/mcp');
    expect(otherReleaseMcpBase('https://assets.invalid', 'release-h')).toBeNull();
  });

  it('reads a reused group from its holder, everything else from the release, and the manifest once', async () => {
    const log: string[] = [];
    const read = urlReader(base, undefined, fake(log));
    expect(await read(splitPaths.stops('ttc'))).toEqual(['from h']);
    expect(await read(splitPaths.historyRoute('ttc', 0))).toEqual({ h: 1 });
    expect(await read(splitPaths.stops('yrt'))).toEqual(['from n']);
    expect(await read(splitPaths.catalog)).toEqual(['n']);
    expect((await read(splitPaths.manifest) as { releaseId: string }).releaseId).toBe('release-n');
    expect(log.filter(k => k.endsWith('manifest.json'))).toHaveLength(1);
    expect(log).toContain('release-h/mcp/agencies/ttc/stops.json');
  });

  it('a release with no manifest reads from its own folder', async () => {
    const read = urlReader('https://data.example/atlas/releases/release-z/mcp', undefined, fake([]));
    expect(await read(splitPaths.stops('ttc'))).toBeNull();
  });
});
