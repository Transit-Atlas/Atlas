import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pinnedReadFor, readPinnedSidecars } from '../historyV2Pin.js';
import JSZip from 'jszip';
import { mdbDatasetsAsArchive, mdbFeedIdOf, parseMbtaArchiveIndex, isSupplementalOnly, latestMainSidecar, latestOnlyBackfillArgs, pickLatestPeriodZip, pickMdbSource, pickZipSource, zipHistoryRouteKeys, zipServiceRange } from '../history-v2-fetch-pinned.js';

// CIV-1430: a pinned rebuild reads each published period at its own refDate.
describe('pinned History v2 rebuild (CIV-1430)', () => {
  it('an old (legacy or re-picked) sidecar is read with the old picker at its refDate; a vote-picked one re-reads its week', () => {
    expect(pinnedReadFor({ refDate: '20181129', refDateQuality: { holiday: false, reason: 'x', repicked: { from: '20181122', reason: 'Thanksgiving' } } as never }))
      .toMatchObject({ refDate: '20181129', overrides: { referenceDate: '20181129', legacyReferenceDate: true } });
    expect(pinnedReadFor({ refDate: '20111215' })).toMatchObject({ overrides: { referenceDate: '20111215', legacyReferenceDate: true } });
    expect(pinnedReadFor({ refDate: '20261118', refDateQuality: { holiday: false, reason: 'v', pickedBy: 'vote', weekStart: '20261116' } as never }))
      .toMatchObject({ refDate: '20261118', overrides: { serviceAnchor: '20261116' } });
  });

  it('reads published sidecars keeping the file key order, and refuses a file whose period disagrees with its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pin-'));
    mkdirSync(join(dir, 'history-v2', 'mbta'), { recursive: true });
    writeFileSync(join(dir, 'history-v2', 'mbta', '20181202.json'), JSON.stringify({ version: 2, slug: 'mbta', periodKey: '20181202', refDate: '20181129', routes: {}, refDateQuality: { holiday: false, reason: 'r' } }));
    const m = readPinnedSidecars(dir, 'mbta');
    expect(Object.keys(m.get('20181202')!)).toEqual(['version', 'slug', 'periodKey', 'refDate', 'routes', 'refDateQuality']);
    writeFileSync(join(dir, 'history-v2', 'mbta', '20191208.json'), JSON.stringify({ version: 2, slug: 'mbta', periodKey: 'other', refDate: '20191206', routes: {} }));
    expect(() => readPinnedSidecars(dir, 'mbta')).toThrow(/do not match the path/);
  });

  it('picks the zip by its main zip hash (mainZipSha256), then by period key, then the MBTA archive feed for the period', () => {
    const index = parseMbtaArchiveIndex('feed_start_date,feed_end_date,feed_version,archive_url,archive_note\n20181128,20181202,"Fall 2018, v1",https://cdn.mbtace.com/archive/20181128.zip,\n20181203,20181231,"Winter",https://cdn.mbtace.com/archive/20181203.zip,\n');
    expect(pickZipSource('20181202', '20181129', 'abcdef0123456789ffff', ['gtfs/archive/mbta/20181202-abcdef0123456789.zip'], index).source)
      .toMatchObject({ kind: 'r2', key: 'gtfs/archive/mbta/20181202-abcdef0123456789.zip' });
    expect(pickZipSource('20181202', '20181129', undefined, ['gtfs/archive/mbta/20181202-1111111111111111.zip'], index).source).toMatchObject({ kind: 'r2' });
    expect(pickZipSource('20181202', '20181129', undefined, [], index).source).toMatchObject({ kind: 'url', url: 'https://cdn.mbtace.com/archive/20181128.zip' });
    expect(pickZipSource('20181202', '20190101', undefined, [], index)).toMatchObject({ source: null });
    // The file named by the period key wins even when refDate is past its listed end (MBTA 20110909, refDate 20111215).
    expect(pickZipSource('20181128', '20181215', undefined, [], index).source).toMatchObject({ kind: 'url', url: 'https://cdn.mbtace.com/archive/20181128.zip' });
    expect(pickZipSource('20181202', '20181129', undefined, [], null)).toMatchObject({ source: null });
  });

  it('reads doubled quotes and a quoted newline in the MBTA archive index, and skips rows without a url or with a bad start date (CIV-5850)', () => {
    const index = parseMbtaArchiveIndex('feed_start_date,feed_end_date,feed_version,archive_url,archive_note\n20181128,20181202,"say ""hi"" x",https://cdn.mbtace.com/archive/20181128.zip,\n20181203,20181231,"two\nlines",https://cdn.mbtace.com/archive/20181203.zip,\nnot-a-date,20190101,"Skip",https://x/,\n20190105,20190131,"short",\n20190201,20190228,"missing url"\n');
    expect(index).toEqual([
      { startDate: '20181128', endDate: '20181202', version: 'say "hi" x', url: 'https://cdn.mbtace.com/archive/20181128.zip' },
      { startDate: '20181203', endDate: '20181231', version: 'two\nlines', url: 'https://cdn.mbtace.com/archive/20181203.zip' },
      { startDate: '20190105', endDate: '20190131', version: 'short', url: '' },
    ]);
  });

  it('reads quoted route names and quoted calendar dates in a candidate zip (CIV-5850)', async () => {
    const zip = new JSZip();
    zip.file('routes.txt', 'route_id,route_short_name,route_long_name\n,,"Five, Main"\nr1,"5","say ""hi""\nnow"\n');
    zip.file('calendar.txt', 'service_id,start_date,end_date\nwk,"20260101","20261231"\n');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect(await zipHistoryRouteKeys(buf)).toEqual(new Set(['Five, Main', '5']));
    expect(await zipServiceRange(buf)).toEqual({ start: '20260101', end: '20261231' });
  });

  // CIV-1862: past periods with no archived zip read the Mobility Database dataset in force on refDate.
  it('reads the MDB feed id from the agency config', () => {
    expect(mdbFeedIdOf({ mdbFeedUrl: 'https://files.mobilitydatabase.org/mdb-2253/latest.zip', feedUrl: 'https://x/y.zip' })).toBe('mdb-2253');
    expect(mdbFeedIdOf({ feedUrl: 'https://files.mobilitydatabase.org/mdb-528/latest.zip' })).toBe('mdb-528');
    expect(mdbFeedIdOf({ feedUrl: 'https://metro.kingcounty.gov/gtfs/google_transit.zip' })).toBeNull();
  });

  it('keeps one MDB dataset per file, picks the one in force on refDate downloaded last before it', () => {
    const ds = (id: string, at: string, hash: string, start: string, end: string) =>
      ({ id, downloaded_at: `${at}T05:00:00Z`, hosted_url: `https://files.mobilitydatabase.org/mdb-1/${id}.zip`, hash, service_date_range_start: start, service_date_range_end: end });
    const feeds = mdbDatasetsAsArchive([
      ds('a1', '2019-09-01', 'h1', '2019-09-01', '2019-12-31'),
      ds('a2', '2019-09-02', 'h1', '2019-09-01', '2019-12-31'), // same file again: kept once
      ds('b', '2019-11-01', 'h2', '2019-11-01', '2020-03-01'),
      { id: 'c', downloaded_at: '2019-10-01T00:00:00Z', hosted_url: 'https://x/c.zip', hash: 'h3' }, // no window: dated by download (CIV-5292)
    ]);
    expect(feeds.map(f => f.url)).toEqual(['https://files.mobilitydatabase.org/mdb-1/a1.zip', 'https://x/c.zip', 'https://files.mobilitydatabase.org/mdb-1/b.zip']);
    expect(feeds[1]).toMatchObject({ startDate: '20191001', endDate: '20191031', datedBy: 'download' });
    // Both in force on 2019-11-20; b was downloaded last before it.
    expect(pickMdbSource('20191120', feeds).source).toMatchObject({ kind: 'url', url: 'https://files.mobilitydatabase.org/mdb-1/b.zip' });
    // Only a1 states a window covering 2019-10-15; c, dated only by its download, gives way to it.
    expect(pickMdbSource('20191015', feeds).source).toMatchObject({ url: 'https://files.mobilitydatabase.org/mdb-1/a1.zip' });
    // A dataset downloaded on refDate itself counts as on or before it.
    expect(pickMdbSource('20190901', [feeds[2], feeds[0]]).source).toMatchObject({ url: 'https://files.mobilitydatabase.org/mdb-1/a1.zip' });
    expect(pickMdbSource('20210101', feeds)).toMatchObject({ source: null });
  });


  it('a superseding rebuild takes the newest upload of the zips named by the period key, never the first by name (CIV-3209)', () => {
    const k = (h: string) => `gtfs/archive/translink/20270103-${h}.zip`;
    const objects = [
      { key: k('0c7de4f37b4578a2'), lastModified: new Date('2026-09-10T00:00:00Z') },
      { key: k('ffff000000000000'), lastModified: new Date('2026-11-25T00:00:00Z') },
      { key: k('8888000000000000'), lastModified: new Date('2026-10-01T00:00:00Z') },
      { key: 'gtfs/archive/translink/20260601-aaaa000000000000.zip', lastModified: new Date('2026-12-01T00:00:00Z') },
    ];
    const candidates = [k('0c7de4f37b4578a2'), k('8888000000000000'), k('ffff000000000000')];
    expect(pickLatestPeriodZip(candidates, objects, {})).toMatchObject({ key: k('ffff000000000000') });
    const tied = objects.map(o => ({ ...o, lastModified: new Date('2026-11-25T00:00:00Z') }));
    expect(pickLatestPeriodZip(candidates, tied, {})).toMatchObject({ key: null });
  });

  it('a superseding rebuild reads the latest main-feed period, skipping a later rail-only one, bus-only when it was built so (CIV-3495)', () => {
    const rail = 'https://example.test/gtfs_rail.zip';
    const bus = { key: 'history-v2/lacmta/20261212.json', refDate: '20260701', routes: { '2': {}, '4': {} }, supplementalRoutes: null };
    const railOnly = { key: 'history-v2/lacmta/20261014.json', refDate: '20261014', routes: { '801': {}, '802': {} }, supplementalRoutes: { [rail]: ['801', '802'] } };
    const merged = { key: 'history-v2/x/20261212.json', refDate: '20261101', routes: { '2': {}, '801': {} }, supplementalRoutes: { [rail]: ['801'] } };
    expect(isSupplementalOnly(railOnly)).toBe(true);
    expect(isSupplementalOnly(merged)).toBe(false);
    expect(latestMainSidecar([railOnly, bus])?.key).toBe(bus.key);
    expect(latestOnlyBackfillArgs([rail], bus)).toEqual(['--bus-only']);
    expect(latestOnlyBackfillArgs([], bus)).toEqual([]);
    expect(latestOnlyBackfillArgs([rail], merged)).toBeNull();
  });
});
