import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseYearArgs, readFeedInfoLine, runYearlyDryRun } from '../historyBackfillDryRun';

// CIV-5023: the MBTA and NORTA dry-run backfills' shared loop; nothing here touches R2 or the network.
const zipWith = async (feedInfo?: string) => {
  const zip = new JSZip();
  if (feedInfo != null) zip.file('feed_info.txt', feedInfo);
  zip.file('stops.txt', 'stop_id\n1\n');
  return zip.generateAsync({ type: 'nodebuffer' });
};
const geojson = (headway: number) => JSON.stringify({ features: [
  { geometry: { type: 'LineString' }, properties: { day: 'Weekday', directionId: 0, routeShortName: '1', routeId: '1', headway, tier: 'frequent' } },
  { geometry: { type: 'Point' }, properties: { stopId: 's' } },
] });
const processed = (headway: number) => ({ geojson: geojson(headway), featureCount: 2, feedQuality: { status: 'good', score: 100, reasons: [] }, noTripPeriodsByRoute: undefined });

describe('history backfill dry run (CIV-5023)', () => {
  it('readFeedInfoLine reads feed_info end date and version, quotes stripped; null without the file', async () => {
    expect(await readFeedInfoLine(await zipWith('"feed_version","feed_end_date"\n"v9","20151231"\n'))).toEqual({ feedExpiry: '20151231', feedVersion: 'v9' });
    expect(await readFeedInfoLine(await zipWith())).toEqual({ feedExpiry: null, feedVersion: null });
  });

  it('readFeedInfoLine keeps a comma inside a quoted value in its field and unescapes doubled quotes (CIV-5850)', async () => {
    expect(await readFeedInfoLine(await zipWith('"feed_version","feed_end_date"\n"v9, beta","20151231"\n'))).toEqual({ feedExpiry: '20151231', feedVersion: 'v9, beta' });
    expect(await readFeedInfoLine(await zipWith('feed_version,feed_end_date\n"say ""hi""",20151231\n'))).toEqual({ feedExpiry: '20151231', feedVersion: 'say "hi"' });
  });

  it('parseYearArgs defaults to the last ten years and rejects a start after the end', () => {
    const year = new Date().getFullYear();
    expect(parseYearArgs([], 'usage')).toEqual({ startYear: year - 10, endYear: year });
    expect(parseYearArgs(['2012', '2014'], 'usage')).toEqual({ startYear: 2012, endYear: 2014 });
    expect(() => parseYearArgs(['2015', '2014'], 'usage')).toThrow('usage');
  });

  it('runs each year in turn: skips a failed download, snapshots only changed headlines, names a snapshot from feed_info or the fallback', async () => {
    const zips = { a: await zipWith('feed_end_date\n20121231\n'), b: await zipWith(), c: await zipWith('feed_version\nv3\n') };
    const headways = [10, 12, 12]; // in the order the loop processes a, b, c
    const fetchStub = (async (url: string) => url === 'x'
      ? { ok: false, status: 404 }
      : { ok: true, arrayBuffer: async () => zips[url as keyof typeof zips] }) as unknown as typeof fetch;
    const run = await runYearlyDryRun('demo', [
      { year: 2011, url: 'x', fallbackPeriodKey: 'f0' },
      { year: 2012, url: 'a', fallbackPeriodKey: 'f1' },
      { year: 2013, url: 'b', fallbackPeriodKey: 'f2' },
      { year: 2014, url: 'c', fallbackPeriodKey: 'f3' },
    ], {
      fetch: fetchStub,
      processGtfsBuffer: (async () => processed(headways.shift()!)) as never,
      log: () => {},
      now: () => 'T',
    });
    expect(run.skipped).toEqual([{ year: 2011, error: 'download failed: 404' }]);
    expect([...run.coverageYears]).toEqual([2012, 2013, 2014]);
    expect(run.reports.map(r => [r.year, r.feedEndDate, r.feedVersion, r.routeFeatures, r.snapshots])).toEqual([
      [2012, '20121231', null, 1, 1], [2013, null, null, 1, 1], [2014, null, 'v3', 1, 0],
    ]);
    expect(run.allSnapshots.map(s => s.key)).toEqual(['history/demo/1/20121231.json', 'history/demo/1/f2.json']);
    expect(JSON.parse(run.allSnapshots[1].body)).toMatchObject({ headway: 12, prevHeadway: 10, processedAt: 'T' });
  });
});
