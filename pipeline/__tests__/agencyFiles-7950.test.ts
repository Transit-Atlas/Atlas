import { describe, expect, it } from 'vitest';
import versionHandler from '../../api/version';
import { agencyFileKey, agencyHolder, agencyReuseHolders, type AgencyFilePointer } from '../../shared/agencyReuse';
import { SITE_READS_NAMED_FILES } from '../../shared/buildId';
import { readReleaseTimetable } from '../../shared/releaseTimetable';
import { ROUTE_ARTIFACT_SCHEMA_VERSION } from '../../shared/artifactSchema';
import { dataReleaseAgencyDayUrl, dataReleaseAgencyUrl, type DataRelease } from '../../src/lib/dataRelease';
import { releaseBaselineReader } from '../releaseDiff';
import { agencyReuseError, reuseTakingFrom } from '../releaseGuard';
import { agencyKeysStillServed } from '../releasePrune';
import { rollbackFileKeys } from '../releaseRollback';
import { readsWhereHeld } from '../releaseReadsOnDisk';

// CIV-7950: a release may take an agency's files from an earlier release and hold only the one that changed, or the other way
// round. These pin what each reader does once a release names a file on its own; the build names none yet.
const folder = (id: string) => `atlas/releases/${id}/agencies`;
const pointer: AgencyFilePointer = {
  releaseId: 'release-c',
  agencyPrefix: folder('release-c'),
  // ttc: its files are in a, its sections in b, and its stops are new in c. yrt: new in c, but its corridors are still b's.
  agencyReuse: { ttc: 'release-a', 'ttc-sections.json': 'release-b', 'ttc-stops.json': 'release-c', 'yrt-corridors.json': 'release-b' },
};

describe('a file a release names on its own', () => {
  it('is read from the release named for it, and the rest of the agency from where they were', () => {
    expect(agencyFileKey(pointer, 'ttc')).toBe(`${folder('release-a')}/ttc.json`);
    expect(agencyFileKey(pointer, 'ttc', '-sections')).toBe(`${folder('release-b')}/ttc-sections.json`);
    expect(agencyFileKey(pointer, 'ttc', '-stops')).toBe(`${folder('release-c')}/ttc-stops.json`);
    expect(agencyFileKey(pointer, 'ttc', '-day-weekday')).toBe(`${folder('release-a')}/ttc-day-weekday.json`);
    expect(agencyFileKey(pointer, 'yrt')).toBe(`${folder('release-c')}/yrt.json`);
    expect(agencyFileKey(pointer, 'yrt', '-corridors')).toBe(`${folder('release-b')}/yrt-corridors.json`);
    expect(agencyHolder(pointer, 'ttc', '-stops')).toBe('release-c');
    expect(agencyReuseHolders(pointer)).toEqual(['release-a', 'release-b']);
  });

  it('is fetched by the site from there, versioned by that release', () => {
    const release: DataRelease = { ...pointer, pmtilesKey: '', overviewPmtilesKey: '', routeArtifactSchemaVersion: ROUTE_ARTIFACT_SCHEMA_VERSION, agencyReuse: { ...pointer.agencyReuse, 'ttc-day-sunday.json': 'release-b' } };
    expect(dataReleaseAgencyUrl(release, 'ttc', false, '-sections')).toMatch(/\/release-b\/agencies\/ttc-sections\.json\?v=release-b$/);
    expect(dataReleaseAgencyUrl(release, 'ttc', false, '-stops')).toMatch(/\/release-c\/agencies\/ttc-stops\.json\?v=release-c$/);
    expect(dataReleaseAgencyDayUrl(release, 'ttc', 'Weekday')).toMatch(/\/release-a\/agencies\/ttc-day-weekday\.json\?v=release-a$/);
    expect(dataReleaseAgencyDayUrl(release, 'ttc', 'Sunday')).toMatch(/\/release-b\/agencies\/ttc-day-sunday\.json\?v=release-b$/);
  });

  it("is an agency's timetable, never the shared one of another week, when the release holds only that", async () => {
    const files: Record<string, string> = { [`${folder('release-c')}/ttc-timetable.json`]: 'its own', 'atlas/ttc-timetable.json': 'another week' };
    const shared: string[] = [];
    const read = (p: AgencyFilePointer) => readReleaseTimetable({ ...p, agencyTimetables: 1 }, 'ttc', async key => files[key] ?? null, slug => shared.push(slug));
    const own = { ...pointer, agencyReuse: { ttc: 'release-a', 'ttc-timetable.json': 'release-c' } };
    expect(await read(own)).toBe('its own');
    delete files[`${folder('release-c')}/ttc-timetable.json`];
    expect(await read(own)).toBeNull();
    expect(shared).toEqual([]);
  });

  it("is what the release check reads, where the check adds the stops' file name itself", async () => {
    const route = JSON.stringify({ type: 'FeatureCollection', features: [] });
    const stops = (n: number) => JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [`stop-${i}`, { name: `Stop ${i}`, lat: 43 + i, lon: -79 }])));
    const asked: string[] = [];
    const files: Record<string, string> = {
      'atlas/release.json': JSON.stringify(pointer),
      [`${folder('release-a')}/ttc.json`]: route, [`${folder('release-a')}/ttc-stops.json`]: stops(1), [`${folder('release-c')}/ttc-stops.json`]: stops(3),
    };
    const live = await releaseBaselineReader(async key => { asked.push(key); return files[key] ?? null; })('ttc');
    expect(asked).toEqual(['atlas/release.json', `${folder('release-a')}/ttc.json`, `${folder('release-c')}/ttc-stops.json`]);
    expect(live?.counts.stops).toBe(3);
  });

  it("changes no other key a check reads, and none for a release that names no file", async () => {
    const echo = async (key: string) => key;
    const plain = ['atlas/ttc-stops.json', 'atlas/release.json', `${folder('release-a')}/ttc.json`, `${folder('release-a')}/ttc-corridors.json`, 'atlas/releases/release-a/mcp/ttc-stops.json'];
    for (const key of plain) expect(await readsWhereHeld(pointer, echo)(key)).toBe(key);
    for (const none of [null, undefined, {}, { agencyReuse: { ttc: 'release-a' } }]) expect(await readsWhereHeld(none, echo)(`${folder('release-a')}/ttc-stops.json`)).toBe(`${folder('release-a')}/ttc-stops.json`);
  });

  it('is never the route file, whose place the agency itself is named by', () => {
    expect(agencyReuseError(pointer)).toBeNull();
    expect(agencyReuseError({ agencyReuse: { 'ttc.json': 'release-a' } })).toContain('ttc.json');
    expect(agencyReuseError({ agencyReuse: { 'ttc-stops.json': 'nope' } })).toContain('ttc-stops.json');
    expect(agencyHolder({ ...pointer, agencyReuse: { ttc: 'release-a', 'ttc.json': 'release-b' } }, 'ttc')).toBe('release-a');
  });
});

describe('the deployed site', () => {
  it('says at /api/version that it reads such files, which the build will ask before it names one', () => {
    let body = '';
    versionHandler(undefined, { statusCode: 0, setHeader: () => undefined, end: (b?: string) => { body = b ?? ''; } } as unknown as Parameters<typeof versionHandler>[1]);
    expect((JSON.parse(body) as { reads: string[] }).reads).toEqual([SITE_READS_NAMED_FILES]);
  });
});

describe('going back a release', () => {
  it('checks each file the target names on its own, where it is', () => {
    const target = { ...pointer, pmtilesKey: 'atlas/releases/release-c/atlas.pmtiles' } as unknown as Parameters<typeof rollbackFileKeys>[0];
    expect(rollbackFileKeys(target, ['ttc', 'yrt'])).toEqual(expect.arrayContaining([
      `${folder('release-a')}/ttc.json`, `${folder('release-b')}/ttc-sections.json`, `${folder('release-c')}/ttc-stops.json`, `${folder('release-c')}/yrt.json`, `${folder('release-b')}/yrt-corridors.json`,
    ]));
  });
});

describe('the clean-up of old releases', () => {
  const key = (id: string, name: string) => `${folder(id)}/${name}`;
  it('keeps a file only in the release it is read from', () => {
    const names = ['ttc.json', 'ttc-sections.json', 'ttc-stops.json', 'yrt.json', 'yrt-corridors.json'];
    const kept = agencyKeysStillServed(['release-a', 'release-b'].flatMap(id => names.map(name => key(id, name))), [pointer.agencyReuse, undefined]);
    expect([...kept].sort()).toEqual([key('release-a', 'ttc.json'), key('release-b', 'ttc-sections.json'), key('release-b', 'yrt-corridors.json')]);
  });

  it('keeps it too where another kept release still reads the agency whole', () => {
    const kept = agencyKeysStillServed([key('release-a', 'ttc-sections.json')], [pointer.agencyReuse, { ttc: 'release-a' }]);
    expect(kept.size).toBe(1);
  });
});

describe('an agency kept on its live files', () => {
  const live = { releaseId: 'release-c', agencyReuse: { ...pointer.agencyReuse } };
  it('takes every file from where the live release has it, and nothing the new release said of it', () => {
    const next = { ttc: 'release-b', 'ttc-corridors.json': 'release-d', grt: 'release-a', 'grt-stops.json': 'release-d' };
    const reuse = reuseTakingFrom(next, ['ttc'], live);
    expect(reuse).toEqual({ grt: 'release-a', 'grt-stops.json': 'release-d', ttc: 'release-a', 'ttc-sections.json': 'release-b', 'ttc-stops.json': 'release-c' });
    const now: AgencyFilePointer = { releaseId: 'release-d', agencyPrefix: folder('release-d'), agencyReuse: reuse };
    for (const suffix of ['', '-sections', '-stops', '-corridors', '-day-weekday']) expect(agencyFileKey(now, 'ttc', suffix), suffix).toBe(agencyFileKey(pointer, 'ttc', suffix));
  });

  it('does so for one the live release holds itself, file by file', () => {
    const now: AgencyFilePointer = { releaseId: 'release-d', agencyPrefix: folder('release-d'), agencyReuse: reuseTakingFrom(undefined, ['yrt'], live) };
    expect(now.agencyReuse).toEqual({ yrt: 'release-c', 'yrt-corridors.json': 'release-b' });
  });
});
