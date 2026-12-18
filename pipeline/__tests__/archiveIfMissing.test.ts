import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { archiveUnchangedFeedIfMissing, tryArchiveHeldFeed, tryArchiveUnchangedFeed } from '../archiveIfMissing';
import { reprocessArchivePick } from '../archivePick';

const fakeR2 = (keys: string[]) => {
  const puts: string[] = [];
  return { puts, deps: { listArchive: async () => keys.map(key => ({ key })), putArchive: async (key: string) => { puts.push(key); } } };
};

// #612: an unchanged feed published without an archive copy is archived when refresh skips it.
describe('archiveUnchangedFeedIfMissing', () => {
  it('archives the skipped feed when the agency has no archived zip', async () => {
    const r2 = fakeR2([]);
    const key = await archiveUnchangedFeedIfMissing('metra', Buffer.from('zip'), '20261231', null, r2.deps);
    expect(key).toMatch(/^gtfs\/archive\/metra\/20261231-[0-9a-f]+\.zip$/);
    expect(r2.puts).toEqual([key]);
  });

  it('archives the live schedule when the archive holds only older ones (cascades-east)', async () => {
    const r2 = fakeR2(['gtfs/archive/cascades-east/20260805.zip', 'gtfs/archive/cascades-east/20260908.zip']);
    const key = await archiveUnchangedFeedIfMissing('cascades-east', Buffer.from('zip'), '20271231', null, r2.deps);
    expect(key).toMatch(/^gtfs\/archive\/cascades-east\/20271231-[0-9a-f]+\.zip$/);
  });

  it('does not add a copy when the same schedule is archived, even with different bytes', async () => {
    const r2 = fakeR2(['gtfs/archive/las-cruces/20271231.zip']);
    expect(await archiveUnchangedFeedIfMissing('las-cruces', Buffer.from('other'), '20271231', null, r2.deps)).toBeNull();
  });

  it('leaves an agency that already has its live schedule archived alone', async () => {
    const r2 = fakeR2(['gtfs/archive/ttc/20261031-79294c53420b9859.zip']);
    expect(await archiveUnchangedFeedIfMissing('ttc', Buffer.from('zip'), '20261031', null, r2.deps)).toBeNull();
    expect(r2.puts).toEqual([]);
  });

  it('ignores non-zip objects', async () => {
    const r2 = fakeR2(['gtfs/archive/duke/notes.json']);
    expect(await archiveUnchangedFeedIfMissing('duke', Buffer.from('zip'), null, 'v1', r2.deps)).not.toBeNull();
  });

  it('on refresh, an archive failure is a warning and the agency stays skipped', async () => {
    const logs: string[] = [];
    const deps = { listArchive: async () => [], putArchive: async () => { throw new Error('R2 503'); } };
    await expect(tryArchiveUnchangedFeed('metra', Buffer.from('zip'), '20261231', null, m => logs.push(m), deps)).resolves.toBeNull();
    expect(logs.join('')).toMatch(/\[warn\] metra: could not archive the unchanged live feed \(R2 503\); kept as skipped/);
  });
});

// #2414: Springfield's December 11 timetable ended January 2, like the one it replaced, so no copy of it was kept.
describe('tryArchiveHeldFeed', () => {
  const timetable = async (start: string) => {
    const zip = new JSZip();
    zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,${start},20270102\n`);
    zip.file('trips.txt', 'route_id,service_id,trip_id\nr,wk,t\n');
    return zip.generateAsync({ type: 'nodebuffer' });
  };

  it('keeps a new timetable that ends the same day as the live one, and a rebuild uses it only once it has started', async () => {
    const files = new Map<string, Buffer>([['gtfs/archive/springfield-mo/20270102-f434633b44ad2e7e.zip', await timetable('20261004')]]);
    const live = [...files.keys()][0];
    const deps = {
      listArchive: async () => [...files.keys()].map(key => ({ key })),
      putArchive: async (key: string, body: Buffer) => { files.set(key, body); },
    };
    const next = await timetable('20261211');
    const key = await tryArchiveHeldFeed('springfield-mo', next, '20270102', null, () => {}, deps);
    expect(key).toMatch(/^gtfs\/archive\/springfield-mo\/20270102-[0-9a-f]{16}\.zip$/);
    expect(files.get(key!)).toBe(next);
    expect(await tryArchiveHeldFeed('springfield-mo', next, '20270102', null, () => {}, deps)).toBeNull();

    const objects = [{ key: live, lastModified: new Date('2026-11-02T12:00:00Z') }, { key: key!, lastModified: new Date('2026-12-08T12:00:00Z') }];
    const pickOn = (today: string) => reprocessArchivePick(objects, { lastFeedExpiry: '20270102' }, today, async k => files.get(k) ?? null);
    expect(await pickOn('20261210')).toMatchObject({ key: live });
    expect(await pickOn('20261211')).toMatchObject({ key });
  });

  it('a failure to keep it is a warning, not a failed refresh', async () => {
    const logs: string[] = [];
    const deps = { listArchive: async () => [], putArchive: async () => { throw new Error('R2 503'); } };
    await expect(tryArchiveHeldFeed('springfield-mo', Buffer.from('zip'), '20270102', null, m => logs.push(m), deps)).resolves.toBeNull();
    expect(logs.join('')).toMatch(/\[warn\] springfield-mo: could not keep the timetable that is set aside \(R2 503\)/);
  });
});
