import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { checkCandidate, expiringFeedCandidates, type ExpiryCheckAgency } from '../feedExpiryCheck';
import { keptCopyReport, pickFeedOrHeldCopy } from '../refresh/heldFeedCopy';

// #2414: Springfield's server refused the download from the day its new timetable started (same end date as the old one).
const timetable = async (start: string, end = '20270102') => {
  const zip = new JSZip();
  zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,${start},${end}\n`);
  zip.file('routes.txt', 'route_id,route_short_name,route_type\nr,1,3\n');
  zip.file('trips.txt', 'route_id,service_id,trip_id\nr,wk,t\n');
  zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\ns1,A,37.2,-93.3\ns2,B,37.3,-93.3\n');
  zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt,08:00:00,08:00:00,s1,1\nt,08:10:00,08:10:00,s2,2\n');
  return zip.generateAsync({ type: 'nodebuffer' });
};
const springfield = { slug: 'springfield-mo', feedUrl: 'https://springfield.example/gtfs.zip', heldFeedStart: '20261211' };
const refuses = async (): Promise<Buffer> => { throw new Error('HTTP 403'); };

describe('a set-aside timetable whose download is refused (#2414)', () => {
  const pick = async (today: string, opts: { download?: (url: string) => Promise<Buffer>; kept?: boolean; fallback?: boolean } = {}) => {
    const old = await timetable('20261004');
    const next = await timetable('20261211');
    const files = new Map([['gtfs/archive/springfield-mo/20270102-old.zip', { buf: old, at: '2026-11-02' }]]);
    if (opts.kept !== false) files.set('gtfs/archive/springfield-mo/20270102-next.zip', { buf: next, at: '2026-12-08' });
    const logs: string[] = [];
    const read: string[] = [];
    const picked = await pickFeedOrHeldCopy(
      springfield,
      [{ kind: 'configured', url: springfield.feedUrl }, ...(opts.fallback ? [{ kind: 'fallback' as const, url: 'https://backup.example/gtfs.zip' }] : [])],
      { download: opts.download ?? refuses, expiryToday: today, log: m => logs.push(m) },
      {
        listArchive: async () => [...files].map(([key, f]) => ({ key, lastModified: new Date(f.at) })),
        getArchive: async key => { read.push(key); return files.get(key)?.buf ?? null; },
      },
    );
    return { picked, old, next, logs: logs.join(''), read };
  };

  it('uses the kept copy from its start date, and says so', async () => {
    const { picked, next, logs } = await pick('20261211');
    expect(picked.buf).toBe(next);
    expect(picked.selectedCandidate).toEqual({ kind: 'kept-copy', url: springfield.feedUrl });
    expect(picked.peekedExpiry).toBe('20270102');
    expect(logs).toContain('using the copy kept of the timetable that started 20261211');
  });

  it('never reads the copy before its start date', async () => {
    const { picked, read } = await pick('20261210');
    expect(picked.buf).toBeNull();
    expect(read).toEqual([]);
  });

  it('keeps today\'s behaviour when no copy was kept, or when the agency answers', async () => {
    expect((await pick('20261211', { kept: false })).picked.buf).toBeNull();
    const served = await timetable('20261004');
    const { picked, read } = await pick('20261211', { download: async () => served });
    expect(picked.buf).toBe(served);
    expect(read).toEqual([]);
  });

  it('prefers the copy to a backup still serving the old timetable, but not to one serving the new', async () => {
    const backup = (buf: Buffer) => async (url: string) => (url.includes('backup') ? buf : refuses());
    expect((await pick('20261211', { fallback: true, download: backup(await timetable('20261004')) })).picked.selectedCandidate?.kind).toBe('kept-copy');
    expect((await pick('20261211', { fallback: true, download: backup(await timetable('20261211')) })).picked.selectedCandidate?.kind).toBe('fallback');
  });

  it('uses the copy when the file served has ended, not while it still runs (SacRT put its old file back)', async () => {
    const ended = await timetable('20260809', '20261210');
    const running = await timetable('20260809', '20261211');
    const { picked, next, logs } = await pick('20261211', { download: async () => ended });
    expect(picked.buf).toBe(next);
    expect(logs).toContain('the file served ended 20261210; using the copy kept');
    expect((await pick('20261210', { download: async () => ended })).picked.buf).toBe(ended);
    expect((await pick('20261211', { download: async () => running })).picked.buf).toBe(running);
  });

  it('the run report names the agency', () => {
    expect(keptCopyReport(['springfield-mo: timetable that started 20261211 (ok)'])).toContain('- springfield-mo: timetable that started 20261211 (ok)');
  });

  it('the daily check starts the refresh on the start date, refused or not, then leaves it alone', async () => {
    const agency: ExpiryCheckAgency = { ...springfield, lastPeekedExpiry: '20270102', lastFeedCheckAt: '20261208' };
    const check = async (a: ExpiryCheckAgency, download: (url: string) => Promise<Buffer>) => {
      const [candidate] = expiringFeedCandidates([a], { todayYmd: '20261211', days: 7 });
      return (await checkCandidate(candidate, download, new Date('2026-12-11T14:00:00Z'))).newer;
    };
    expect(expiringFeedCandidates([agency], { todayYmd: '20261210', days: 7 })).toEqual([]);
    expect(await check(agency, refuses)).toBe(true);
    const sameEnd = await timetable('20261211');
    expect(await check(agency, async () => sameEnd)).toBe(true);
    expect(await check({ ...agency, lastFeedCheckAt: '20261212' }, refuses)).toBe(false);
  });
});
