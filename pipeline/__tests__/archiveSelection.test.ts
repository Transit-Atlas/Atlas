import { describe, expect, it } from 'vitest';
import { recordedFeedExpiry } from '../refreshMeta.js';
import JSZip from 'jszip';
import { archiveKeyServiceDate, newestArchivedZipStem, feedDateRefusal, matchesExpiredFeedPin, liveExpiryToCompare, pinnedFeedExpiry, selectArchiveForAgency, selectByFeedDates, type ArchiveObject } from '../archiveSelection.js';
import { peekFeedDates, zipFileDate, type FeedDates } from '../feedDates.js';
import { countArtifacts, dropGuardRefusal, outputDropRefusal, routeIdDropNote } from '../dropGuard.js';
import { includeHiddenArgError, includeUnrefreshedArgError, reprocessAllowsMissingLive, isReprocessTarget, reprocessCountryLaunchSkip } from '../reprocessArgs.js';

const obj = (slug: string, name: string, iso: string | null): ArchiveObject => ({
  key: `gtfs/archive/${slug}/${name}`,
  lastModified: iso ? new Date(iso) : null,
});

describe('archiveKeyServiceDate', () => {
  it('reads the leading service date and ignores undated names', () => {
    expect(archiveKeyServiceDate('gtfs/archive/a/20261128-a4634dda6cc46dcb.zip')).toBe('20261128');
    expect(archiveKeyServiceDate('gtfs/archive/a/20270501.zip')).toBe('20270501');
    expect(archiveKeyServiceDate('gtfs/archive/a/unknown-20260813-b0eaae35.zip')).toBeNull();
    expect(archiveKeyServiceDate('gtfs/archive/a/AUG17_3_1.zip')).toBeNull();
  });
});

describe('selectArchiveForAgency', () => {
  it('sun-tran: picks the newest upload, not the alphabetically last unknown- zip', () => {
    const objects = [
      obj('sun-tran', '20260516.zip', '2026-08-10T21:28:23Z'),
      obj('sun-tran', '20261128-a4634dda6cc46dcb.zip', '2026-08-24T18:06:47Z'),
      obj('sun-tran', 'unknown-20260813-b0eaae3599dbfe3e05cf69e3.zip', '2026-08-13T22:48:25Z'),
    ];
    const selection = selectArchiveForAgency(objects, { lastFeedExpiry: '20261128' });
    expect(selection).toMatchObject({ ok: true, key: 'gtfs/archive/sun-tran/20261128-a4634dda6cc46dcb.zip' });
  });

  it('communitytransit: ignores the legacy AUG17 zip that sorts last', () => {
    const objects = [
      obj('communitytransit', '20180922.zip', '2026-06-29T20:58:53Z'),
      obj('communitytransit', '20251212.zip', '2026-06-29T20:59:26Z'),
      obj('communitytransit', '20261211-0318aacc3c70915f.zip', '2026-10-07T01:12:40Z'),
      obj('communitytransit', '20261211-9afc11cb647f03d6.zip', '2026-10-03T16:50:01Z'),
      obj('communitytransit', 'AUG17_3_1.zip', '2026-06-29T20:58:48Z'),
    ];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20261211' }))
      .toMatchObject({ ok: true, key: 'gtfs/archive/communitytransit/20261211-0318aacc3c70915f.zip' });
  });

  it('art: orders hash variants of the same expiry by upload time', () => {
    const objects = [
      obj('art', '20271231-59c8c21b697a68b9.zip', '2026-10-03T16:54:25Z'),
      obj('art', '20271231-a6648eb7d6754139.zip', '2026-10-07T01:16:44Z'),
      obj('art', '20271231-ac63e8975163dca3.zip', '2026-09-14T12:39:27Z'),
    ];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20271231' }))
      .toMatchObject({ ok: true, key: 'gtfs/archive/art/20271231-a6648eb7d6754139.zip' });
  });

  it('ttc (#1767): the newest upload is the zip the last refresh processed, so an older file whose key date is later does not win', () => {
    // S1000544's feed_info ends 20261219 (its key) while its calendar runs to 20261221, the live record's expiry, which an
    // older TTC file's key carries: the rebuild took that file and published its stop names.
    const objects = [
      obj('ttc', '20261221-3bd40192f403dc8d.zip', '2026-10-31T12:00:00Z'),
      obj('ttc', '20261219-a2c8d495bf7b06fe.zip', '2026-11-13T12:00:00Z'),
    ];
    const live = { lastFeedExpiry: '20261221', lastRawArchiveKey: '20261219-a2c8d495bf7b06fe' };
    expect(selectArchiveForAgency(objects, live, '20261125')).toMatchObject({ ok: true, key: 'gtfs/archive/ttc/20261219-a2c8d495bf7b06fe.zip' });
    // Without the record (agencies refreshed before #1423 stamped it) the old rule stands.
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20261221' }, '20261125')).toMatchObject({ ok: true, key: 'gtfs/archive/ttc/20261221-3bd40192f403dc8d.zip' });
  });

  it('#1767: a backfill uploaded after the processed zip still does not win, recorded or not', () => {
    const objects = [
      obj('norta', '20210506.zip', '2026-09-17T17:13:45Z'),
      obj('norta', '20270124-3b32471680f57363.zip', '2026-08-27T21:09:32Z'),
    ];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20270124', lastRawArchiveKey: '20270124-3b32471680f57363' }))
      .toMatchObject({ ok: true, key: 'gtfs/archive/norta/20270124-3b32471680f57363.zip' });
  });

  it('#1767: a newest upload the last refresh did not process (a manual process run) leaves the old rule in charge', () => {
    const objects = [
      obj('ttc', '20261221-3bd40192f403dc8d.zip', '2026-11-20T12:00:00Z'),
      obj('ttc', '20261219-a2c8d495bf7b06fe.zip', '2026-11-21T12:00:00Z'),
    ];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20261221', lastRawArchiveKey: '20261221-3bd40192f403dc8d' }, '20261125'))
      .toMatchObject({ ok: true, key: 'gtfs/archive/ttc/20261221-3bd40192f403dc8d.zip' });
  });

  it('norta: a later backfill of an old feed does not beat the current one', () => {
    const objects = [
      obj('norta', '20200202.zip', '2026-09-17T17:11:18Z'),
      obj('norta', '20210506.zip', '2026-09-17T17:13:45Z'),
      obj('norta', '20270124-3b32471680f57363.zip', '2026-08-27T21:09:32Z'),
    ];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20270124' }))
      .toMatchObject({ ok: true, key: 'gtfs/archive/norta/20270124-3b32471680f57363.zip' });
  });

  it('path: a bulk migration picks the latest service date, leaving the expiry check to refuse it', () => {
    const objects = [
      obj('path', '20240903.zip', '2026-09-04T21:20:28Z'),
      obj('path', '20250522.zip', '2026-09-04T21:20:31Z'),
      obj('path', 'en.zip', '2026-09-04T21:20:07Z'),
    ];
    const selection = selectArchiveForAgency(objects, { lastFeedExpiry: '20260601' });
    expect(selection).toMatchObject({ ok: true, key: 'gtfs/archive/path/20250522.zip' });
    expect(feedDateRefusal('20250522', '20260601', '20261010')).toMatch(/before today/);
  });

  it('refuses when upload order and service dates disagree and nothing matches the live feed', () => {
    const objects = [
      obj('grt', '20260426-071369b92e6aeb7d.zip', '2026-10-07T00:00:00Z'),
      obj('grt', '20261220-aaaaaaaaaaaaaaaa.zip', '2026-09-01T00:00:00Z'),
    ];
    const selection = selectArchiveForAgency(objects, { lastFeedExpiry: '20261129' });
    expect(selection).toMatchObject({ ok: false, noArchive: false });
    expect(selection.reason).toMatch(/cannot tell which archived zip is newest/);
  });

  it('st-george (#1355): the zip carrying the live feed\'s expiry wins over an older upload with a later placeholder date', () => {
    const objects = [
      obj('st-george', '20310130-873a2da3c5cb110b.zip', '2026-10-13T12:00:00Z'),
      obj('st-george', '20271231-79ad5c2333e514ce.zip', '2026-11-05T02:10:00Z'),
    ];
    const selection = selectArchiveForAgency(objects, { lastFeedExpiry: '20271231' });
    expect(selection).toMatchObject({ ok: true, key: 'gtfs/archive/st-george/20271231-79ad5c2333e514ce.zip' });
    expect(selection.reason).toMatch(/matching the live feed/);
    // Legitimate: with the old feed live, the newest upload is not the live feed and nothing else matches: refused, as before.
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20310130' })).toMatchObject({ ok: true, key: 'gtfs/archive/st-george/20310130-873a2da3c5cb110b.zip' });
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20281106' })).toMatchObject({ ok: false, noArchive: false });
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: null })).toMatchObject({ ok: false, noArchive: false });
  });

  it('refuses tied upload times with no service dates', () => {
    const objects = [
      obj('x', 'unknown-aaaa.zip', '2026-10-08T23:16:33Z'),
      obj('x', 'unknown-bbbb.zip', '2026-10-08T23:16:33Z'),
    ];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: null })).toMatchObject({ ok: false, noArchive: false });
  });

  it('refuses missing timestamps when the latest dated zips cannot be ordered', () => {
    const objects = [obj('x', '20261105-aaaa.zip', null), obj('x', '20261105-bbbb.zip', null)];
    expect(selectArchiveForAgency(objects, { lastFeedExpiry: '20261105' })).toMatchObject({ ok: false, noArchive: false });
  });

  it('reports an agency with no archived zip as noArchive so it is skipped', () => {
    expect(selectArchiveForAgency([], { lastFeedExpiry: '20501230' })).toMatchObject({ ok: false, noArchive: true });
    expect(selectArchiveForAgency([obj('duke', 'notes.json', '2026-01-01T00:00:00Z')], {}))
      .toMatchObject({ ok: false, noArchive: true });
  });
});

describe('selectByFeedDates: dates inside each zip when key dates and uploads disagree (#859)', () => {
  const TODAY = '20261014';
  const dates = (feedStart: string | null, feedExpiry: string | null, feedVersion: string | null = null): FeedDates => ({ feedStart, feedExpiry, feedVersion });
  const pickAfterRefusal = (objects: ArchiveObject[], lastFeedExpiry: string, peeked: Record<string, FeedDates>) => {
    const first = selectArchiveForAgency(objects, { lastFeedExpiry }, TODAY);
    expect(first.ok).toBe(false);
    return selectByFeedDates(objects.map(obj => ({ obj, dates: peeked[obj.key.split('/').pop()!] })), TODAY, first.reason);
  };

  it('grt: an expired feed re-uploaded after the current one does not win', () => {
    const objects = [
      obj('grt', '20261220-23b0c600ee92ccab.zip', '2026-08-17T07:10:00Z'),
      obj('grt', '20260426-071369b92e6aeb7d.zip', '2026-08-27T20:55:00Z'),
    ];
    const selection = pickAfterRefusal(objects, '20260426', {
      '20261220-23b0c600ee92ccab.zip': dates('20260817', '20261220'),
      '20260426-071369b92e6aeb7d.zip': dates('20260213', '20260426'),
    });
    expect(selection).toMatchObject({ ok: true, key: 'gtfs/archive/grt/20261220-23b0c600ee92ccab.zip' });
  });

  it('seattle-monorail: a legacy key named for an old date, uploaded later, does not win', () => {
    const objects = [
      obj('seattle-monorail', '20261130.zip', '2026-08-10T05:01:00Z'),
      obj('seattle-monorail', '20240501.zip', '2026-08-10T08:08:00Z'),
    ];
    const selection = pickAfterRefusal(objects, '20270530', {
      '20261130.zip': dates('20250902', '20270530', '2026-Apr-A'),
      '20240501.zip': dates('20230528', '20240501', 'UTC: 28-Nov-2023 22:52'),
    });
    expect(selection).toMatchObject({ ok: true, key: 'gtfs/archive/seattle-monorail/20261130.zip' });
  });

  it.each(['cascades-east', 'las-cruces', 'san-angelo'])('%s: two copies of the same feed under legacy keys resolve to one', slug => {
    const objects = [
      obj(slug, '20260908.zip', '2026-08-10T05:01:00Z'),
      obj(slug, '20260805.zip', '2026-08-10T08:08:00Z'),
    ];
    const same = dates('20250101', '20271231', '20250228');
    const selection = pickAfterRefusal(objects, '20271231', { '20260908.zip': same, '20260805.zip': same });
    expect(selection).toMatchObject({ ok: true, key: `gtfs/archive/${slug}/20260805.zip` });
    expect(selection.reason).toContain('2 archived copies of the same feed');
  });

  it('st-george (#1355): a zip in service whose own end date is the live feed\'s expiry wins over one running later by a placeholder', () => {
    const old = { obj: obj('st-george', '20310130-873a2da3c5cb110b.zip', '2026-10-13T12:00:00Z'), dates: { feedStart: '20251013', feedExpiry: '20310130', feedVersion: '20251013', feedInfoEnd: null } };
    const city = { obj: obj('st-george', '20271231-79ad5c2333e514ce.zip', '2026-11-05T02:10:00Z'), dates: { feedStart: '20261101', feedExpiry: '20271231', feedVersion: '20261101', feedInfoEnd: null } };
    expect(selectByFeedDates([old, city], '20261106', 'why', '20271231')).toMatchObject({ ok: true, key: city.obj.key });
    expect(selectByFeedDates([old, city], '20261106', 'why', '20271231').reason).toMatch(/live feed's expiry/);
    // Legitimate: no live expiry, or one matching no zip, keeps the latest-running zip as before.
    expect(selectByFeedDates([old, city], '20261106', 'why')).toMatchObject({ ok: true, key: old.obj.key });
    expect(selectByFeedDates([old, city], '20261106', 'why', '20281106')).toMatchObject({ ok: true, key: old.obj.key });
    // Legitimate: copies of the live feed tied on its date still take the newest upload (texarkana).
    const copy = { obj: obj('st-george', '20271231-bbbbbbbbbbbbbbbb.zip', '2026-11-06T02:10:00Z'), dates: city.dates };
    expect(selectByFeedDates([old, city, copy], '20261106', 'why', '20271231')).toMatchObject({ ok: true, key: copy.obj.key });
  });

  it('sacrt: stays refused when no archived zip is in service', () => {
    const objects = [
      obj('sacrt', '20250614.zip', '2026-07-29T18:52:00Z'),
      obj('sacrt', '20250405-165c27e622e7087c.zip', '2026-08-27T21:05:00Z'),
    ];
    const selection = pickAfterRefusal(objects, '20270102', {
      '20250614.zip': dates('20250406', '20250614', 'Spring_2025'),
      '20250405-165c27e622e7087c.zip': dates('20250105', '20250405', 'January_2025'),
    });
    expect(selection).toMatchObject({ ok: false, noArchive: false });
    expect(selection.reason).toContain('no archived zip is in service by its own dates');
  });

  it('stays refused when two different feeds run to the same date', () => {
    const objects = [obj('x', '20270101-a.zip', '2026-08-10T05:00:00Z'), obj('x', '20260101-b.zip', '2026-08-11T05:00:00Z')];
    const selection = selectByFeedDates([
      { obj: objects[0], dates: dates('20260801', '20270101', 'v1') },
      { obj: objects[1], dates: dates('20260901', '20270101', 'v2') },
    ], TODAY, 'prior');
    expect(selection).toMatchObject({ ok: false });
    expect(selection.reason).toContain('2 different feeds run to 20270101');
  });
});

describe('feedDateRefusal', () => {
  it('accepts a current feed at least as new as the live one', () => {
    expect(feedDateRefusal('20261128', '20261128', '20261010')).toBeNull();
    expect(feedDateRefusal('20270101', '20261128', '20261010')).toBeNull();
    expect(feedDateRefusal('20270101', null, '20261010')).toBeNull();
  });

  it('refuses undated, expired, or older-than-live feeds', () => {
    expect(feedDateRefusal(null, '20261128', '20261010')).toMatch(/no service dates/);
    expect(feedDateRefusal('20261001', null, '20261010')).toMatch(/before today/);
    expect(feedDateRefusal('20261101', '20261128', '20261010')).toMatch(/older than the live data/);
  });

  it('compares an uncapped placeholder live expiry at the same two-year cap as the zip (CIV-1245)', () => {
    // Waukesha: live stamped 20991231 before capping; the same feed now records today + 2 years.
    expect(feedDateRefusal('20281103', '20991231', '20261102')).toBeNull();
    expect(feedDateRefusal('20281103', '20310130', '20261102')).toBeNull();
    // A zip that really ends sooner than the cap is still older than a placeholder live feed.
    expect(feedDateRefusal('20270101', '20501230', '20261102')).toMatch(/older than the live data/);
    // A real live end date within two years is compared as is.
    expect(feedDateRefusal('20261231', '20270131', '20261102')).toMatch(/older than the live data/);
  });

  it('caps the live side on the same day as the zip side when the agency date is ahead of UTC', () => {
    // The zip was capped on the UTC date (20261102 -> 20281102); the agency's own date is 20261103.
    expect(feedDateRefusal('20281102', '20991231', '20261103', null, '20261102')).toBeNull();
    // Capping the live side on the agency date would read the same feed as one day older.
    expect(feedDateRefusal('20281102', '20991231', '20261103')).toMatch(/older than the live data/);
  });
});

describe('liveExpiryToCompare (CIV-3091, #1890)', () => {
  const kingston = { lastFeedExpiry: '20271115', lastRawArchiveKey: '20271115-d9ac3c697d060b79' };

  it('skips the older-than-live check only for the exact file the last refresh processed', () => {
    // Kingston: the same file now ends 20270103 under #1768's rule, recorded as 20271115 before it.
    const key = 'gtfs/archive/kingston/20271115-d9ac3c697d060b79.zip';
    expect(liveExpiryToCompare(key, kingston)).toBeNull();
    expect(feedDateRefusal('20270103', liveExpiryToCompare(key, kingston), '20261126')).toBeNull();
    // An ended file is still refused.
    expect(feedDateRefusal('20261101', liveExpiryToCompare(key, kingston), '20261126')).toMatch(/before today/);
  });

  it('keeps the live expiry for any other file, a pinned or local input, or a record with no archive key', () => {
    expect(liveExpiryToCompare('gtfs/archive/kingston/20271115-aaaaaaaaaaaaaaaa.zip', kingston)).toBe('20271115');
    expect(feedDateRefusal('20270103', liveExpiryToCompare('gtfs/archive/kingston/20270103-bbbb.zip', kingston), '20261126')).toMatch(/older than the live data/);
    expect(liveExpiryToCompare(null, kingston)).toBe('20271115');
    expect(liveExpiryToCompare('gtfs/archive/kingston/20271115-d9ac3c697d060b79.zip', { lastFeedExpiry: '20271115' })).toBe('20271115');
    expect(liveExpiryToCompare('x.zip', {})).toBeNull();
  });
});

describe('expiredFeedPin (#1036, Rockford)', () => {
  const pin = { feedVersion: 'S1000085', feedExpiry: '20261010' };

  it('matches only the exact approved feed', () => {
    expect(matchesExpiredFeedPin(pin, { feedVersion: 'S1000085', feedExpiry: '20261010' })).toBe(true);
    // A newer feed at the same URL, or the 2023 Mobility Database copy, is not the approved one.
    expect(matchesExpiredFeedPin(pin, { feedVersion: 'S1000090', feedExpiry: '20270110' })).toBe(false);
    expect(matchesExpiredFeedPin(pin, { feedVersion: 'S1000085', feedExpiry: '20261011' })).toBe(false);
    expect(matchesExpiredFeedPin(pin, { feedVersion: null, feedExpiry: '20240611' })).toBe(false);
    expect(matchesExpiredFeedPin(undefined, { feedVersion: 'S1000085', feedExpiry: '20261010' })).toBe(false);
  });

  it('lets the pinned feed past the ended check only', () => {
    expect(feedDateRefusal('20261010', '20261010', '20261027', '20261010')).toBeNull();
    // Another ended feed, or another agency with no pin, is still refused.
    expect(feedDateRefusal('20240611', '20261010', '20261027', '20261010')).toMatch(/before today/);
    expect(feedDateRefusal('20261010', '20261010', '20261027')).toMatch(/before today/);
    // The older-than-live check still holds for the pinned feed.
    expect(feedDateRefusal('20261010', '20261128', '20261027', '20261010')).toMatch(/older than the live data/);
  });

  it('gives the publish gate the pinned expiry only when the recorded feed is the pinned one (CIV-3090, #1889)', () => {
    // Rockford's index record: built from S1000085, ended 20261010.
    expect(pinnedFeedExpiry(pin, { feedVersion: 'S1000085', feedExpiry: '20261010' })).toBe('20261010');
    // A different recorded feed, an unrecorded version, or no pin: no pinned expiry, so the gate stays red.
    expect(pinnedFeedExpiry(pin, { feedVersion: 'S1000090', feedExpiry: '20270110' })).toBeNull();
    expect(pinnedFeedExpiry(pin, { feedVersion: null, feedExpiry: '20261010' })).toBeNull();
    expect(pinnedFeedExpiry(undefined, { feedVersion: 'S1000085', feedExpiry: '20261010' })).toBeNull();
  });
});

describe('reprocessCountryLaunchSkip (#668)', () => {
  const registry = [
    { slug: 'ttc', region: 'Ontario', center: [43.65, -79.38] as [number, number] },
    { slug: 'metz', region: 'Grand Est', center: [49.12, 6.18] as [number, number], shows: 'mac' },
  ];

  it('skips an unlaunched-country agency on --write, even when named with --include-hidden', () => {
    expect(reprocessCountryLaunchSkip(registry[1], registry, { write: true, forceLaunch: false }))
      .toMatch(/unlaunched country: France.*--i-am-launching-country/);
  });

  it('allows it with --i-am-launching-country, in a dry run, and for launched countries', () => {
    expect(reprocessCountryLaunchSkip(registry[1], registry, { write: true, forceLaunch: true })).toBeNull();
    expect(reprocessCountryLaunchSkip(registry[1], registry, { write: false, forceLaunch: false })).toBeNull();
    expect(reprocessCountryLaunchSkip(registry[0], registry, { write: true, forceLaunch: false })).toBeNull();
  });
});

describe('peekFeedDates', () => {
  it('uses the latest calendar date, not only feed_info', async () => {
    const zip = new JSZip();
    zip.file('feed_info.txt', 'feed_publisher_name,feed_end_date,feed_version\nX,20261001,v7\n');
    zip.file('calendar.txt', 'service_id,start_date,end_date\nwk,20260101,20261128\n');
    zip.file('calendar_dates.txt', 'service_id,date,exception_type\nwk,20261231,2\n');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect(await peekFeedDates(buf)).toEqual({ feedStart: '20260101', feedInfoStart: null, feedExpiry: '20261128', feedVersion: 'v7', feedInfoEnd: '20261001', calendarOnlyEnd: '20261128', feedContact: null });
  });

  it('reads a future start from calendar.txt (Breeze/scat starts Oct 19)', async () => {
    const zip = new JSZip();
    zip.file('feed_info.txt', 'feed_publisher_name,feed_start_date,feed_end_date\nX,20261001,20261204\n');
    zip.file('calendar.txt', 'service_id,start_date,end_date\nwk,20261019,20261204\n');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect((await peekFeedDates(buf)).feedStart).toBe('20261019');
  });

  it('counts only the kept routes\' services when routes are excluded (#1140, Snowmass)', async () => {
    // Snowmass, CIV-829: route 3 runs to Nov 25; the excluded BC-SMI/SMI-BC run to Dec 29.
    const zip = new JSZip();
    zip.file('feed_info.txt', 'feed_publisher_name,feed_end_date\nX,20261125\n');
    zip.file('calendar.txt', 'service_id,start_date,end_date\nvillage,20260921,20261125\nbc,20260921,20261229\n');
    zip.file('calendar_dates.txt', 'service_id,date,exception_type\nbc,20261230,1\n');
    zip.file('routes.txt', 'route_id,route_short_name\nr3,3\nr10,BC-SMI\nr11,SMI-BC\n');
    zip.file('trips.txt', 'route_id,service_id,trip_id\nr3,village,a\nr10,bc,b\nr11,bc,c\n');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect((await peekFeedDates(buf)).feedExpiry).toBe('20261230');
    const kept = await peekFeedDates(buf, ['BC-SMI', 'SMI-BC']);
    expect(kept.feedExpiry).toBe('20261125');
    expect(kept.calendarOnlyEnd).toBe('20261125');
    // A list naming no route in the feed changes nothing; a shared service stays counted.
    expect((await peekFeedDates(buf, ['X9'])).feedExpiry).toBe('20261230');
    expect((await peekFeedDates(buf, ['BC-SMI'])).feedExpiry).toBe('20261230');
  });

  it('returns nulls for an unreadable zip', async () => {
    expect(await peekFeedDates(Buffer.from('not a zip'))).toEqual({ feedStart: null, feedExpiry: null, feedVersion: null, feedInfoEnd: null });
  });
});

describe('output drop guard', () => {
  const geojson = (routes: number, points: number) => JSON.stringify({
    type: 'FeatureCollection',
    features: [
      ...Array.from({ length: routes }, (_, i) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { routeId: `r${i}` } })),
      ...Array.from({ length: routes }, (_, i) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { routeId: `r${i}` } })),
      ...Array.from({ length: points }, () => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} })),
    ],
  });
  const stops = (n: number) => JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, {}])));

  it('counts distinct routes, stop points and stops.json entries', () => {
    expect(countArtifacts(geojson(3, 5), stops(4))).toEqual({ stops: 4, stopPoints: 5, routes: 3, lines: 3, stopsServed: {}, departures: {} });
    expect(countArtifacts(geojson(1, 0), null)).toEqual({ stops: 0, stopPoints: 0, routes: 1, lines: 1, stopsServed: {}, departures: {} });
  });

  it('refuses sun-tran-style and communitytransit-style drops', () => {
    expect(outputDropRefusal({ stops: 2151, stopPoints: 2151, routes: 40, lines: 40 }, { stops: 344, stopPoints: 344, routes: 18, lines: 18 }))
      .toMatch(/stops 2151 -> 344.*lines 40 -> 18/);
    expect(outputDropRefusal({ stops: 1652, stopPoints: 1652, routes: 30 }, { stops: 213, stopPoints: 213, routes: 30 }))
      .toMatch(/stops 1652 -> 213/);
  });

  it('allows small changes, growth, and a live count of zero', () => {
    expect(outputDropRefusal({ stops: 100, stopPoints: 100, routes: 10 }, { stops: 81, stopPoints: 95, routes: 8 })).toBeNull();
    expect(outputDropRefusal({ stops: 0, stopPoints: 240, routes: 4 }, { stops: 230, stopPoints: 240, routes: 4 })).toBeNull();
  });

  // CIV-3961: lines, stops and departures decide, never raw route ids.
  const line = (routeId: string, routeShortName: string, day: string, departuresInDay: number, stopOrder?: string[]) =>
    ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { routeId, routeShortName, day, departuresInDay, ...(stopOrder ? { stopOrder } : {}) } });
  const network = (features: unknown[], points: number) => JSON.stringify({ type: 'FeatureCollection', features: [
    ...features, ...Array.from({ length: points }, () => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} })),
  ] });

  it('passes a feed whose per-direction route ids are paired into one (STL, #2094)', () => {
    // Before: each of 51 lines had one route id per direction (102 ids). After: one id per line.
    const before = Array.from({ length: 51 }, (_, i) => [line(`${i}E`, `${i}`, 'Weekday', 40), line(`${i}O`, `${i}`, 'Weekday', 40)]).flat();
    const after = Array.from({ length: 51 }, (_, i) => [line(`${i}E`, `${i}`, 'Weekday', 40), line(`${i}E`, `${i}`, 'Weekday', 40)]).flat();
    // Stop points are one per stop per route id, so they halve with the ids (5689 -> 2845 in the real feed).
    const live = countArtifacts(network(before, 1800), stops(900));
    const next = countArtifacts(network(after, 900), stops(900));
    expect([live.routes, next.routes, live.stopPoints, next.stopPoints]).toEqual([102, 51, 1800, 900]);
    expect([live.lines, next.lines, live.departures, next.departures]).toEqual([51, 51, { Weekday: 4080 }, { Weekday: 4080 }]);
    expect(outputDropRefusal(live, next)).toBeNull();
  });

  it('still refuses a real loss of lines and stops (Advance Transit: 3 of 12 routes, 60 of 189 stops)', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => line(`r${i}`, `${i}`, 'Weekday', 20));
    expect(outputDropRefusal(countArtifacts(network(lines(12), 189), stops(189)), countArtifacts(network(lines(9), 129), stops(129))))
      .toMatch(/stops 189 -> 129.*lines 12 -> 9/);
  });

  it('refuses a sharp drop in departures with every line still there', () => {
    const day = (n: number) => Array.from({ length: 10 }, (_, i) => line(`r${i}`, `${i}`, 'Weekday', n));
    expect(outputDropRefusal(countArtifacts(network(day(50), 100), stops(100)), countArtifacts(network(day(30), 100), stops(100))))
      .toMatch(/Weekday departures 500 -> 300/);
  });

  it('checks each day type on its own: a Saturday that loses its departures or stops is refused while weekdays hold', () => {
    const week = (satDepartures: number, satStops: number) => [
      ...Array.from({ length: 10 }, (_, i) => line(`r${i}`, `${i}`, 'Weekday', 50, [`s${i}`, `t${i}`])),
      ...Array.from({ length: 10 }, (_, i) => line(`r${i}`, `${i}`, 'Saturday', satDepartures, i < satStops ? [`s${i}`, `t${i}`] : [`s${i}`])),
    ];
    const live = countArtifacts(network(week(20, 10), 0), stops(20));
    expect(live.stopsServed).toEqual({ Weekday: 20, Saturday: 20 });
    expect(outputDropRefusal(live, countArtifacts(network(week(10, 10), 0), stops(20)))).toMatch(/Saturday departures 200 -> 100/);
    expect(outputDropRefusal(live, countArtifacts(network(week(20, 5), 0), stops(20)))).toMatch(/Saturday stopsServed 20 -> 15/);
    expect(outputDropRefusal(live, countArtifacts(network(week(20, 10), 0), stops(20)))).toBeNull();
  });

  it('passes a real loss of lines under 20% (12 -> 10 lines, its stops and departures with them)', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => line(`r${i}`, `${i}`, 'Weekday', 20, [`s${i}`, `t${i}`]));
    const [live, next] = [countArtifacts(network(lines(12), 0), stops(24)), countArtifacts(network(lines(10), 0), stops(20))];
    expect([live.lines, next.lines, live.stopsServed, next.stopsServed]).toEqual([12, 10, { Weekday: 24 }, { Weekday: 20 }]);
    expect(outputDropRefusal(live, next)).toBeNull();
  });

  it('notes a sharp fall in route ids, without refusing it', () => {
    expect(routeIdDropNote({ stops: 900, stopPoints: 1800, routes: 102, lines: 51 }, { stops: 900, stopPoints: 900, routes: 51, lines: 51 }))
      .toMatch(/route ids 102 -> 51.*lines 51 -> 51/);
    expect(routeIdDropNote({ stops: 9, stopPoints: 9, routes: 10, lines: 10 }, { stops: 9, stopPoints: 9, routes: 9, lines: 9 })).toBeNull();
  });

  it('reads stop points only where the live data has no stops index', () => {
    expect(outputDropRefusal({ stops: 0, stopPoints: 240, routes: 4, lines: 4 }, { stops: 0, stopPoints: 100, routes: 4, lines: 4 })).toMatch(/stopPoints 240 -> 100/);
    expect(outputDropRefusal({ stops: 240, stopPoints: 480, routes: 4, lines: 4 }, { stops: 240, stopPoints: 240, routes: 4, lines: 4 })).toBeNull();
  });

  it('counts a line with no short name by its route id', () => {
    expect(countArtifacts(network([line('a', '', 'Weekday', 1), line('b', ' ', 'Weekday', 1), line('c', 'X', 'Weekday', 1), line('d', 'X', 'Sunday', 5)], 0), null))
      .toEqual({ stops: 0, stopPoints: 0, routes: 4, lines: 3, stopsServed: {}, departures: { Weekday: 3, Sunday: 5 } });
  });

  it('refuses a drop just past 20%', () => {
    expect(outputDropRefusal({ stops: 100, stopPoints: 100, routes: 10 }, { stops: 79, stopPoints: 100, routes: 10 })).toMatch(/stops 100 -> 79/);
  });
});

describe('isReprocessTarget', () => {
  const live = { lastFeedExpiry: '20261128' };

  it('skips hidden agencies by default', () => {
    expect(isReprocessTarget(live)).toBe(true);
    expect(isReprocessTarget({ ...live, shows: 'mac' })).toBe(false);
  });

  it('processes a hidden agency only when hidden ones are explicitly included', () => {
    expect(isReprocessTarget({ ...live, shows: 'mac' }, { includeHidden: true })).toBe(true);
  });

  it('never processes staged, pending or never-refreshed agencies, even with includeHidden', () => {
    expect(isReprocessTarget({ ...live, shows: 'mac', staged: true }, { includeHidden: true })).toBe(false);
    expect(isReprocessTarget({ ...live, shows: 'mac', pmtilesPending: true }, { includeHidden: true })).toBe(false);
    expect(isReprocessTarget({ shows: 'mac' }, { includeHidden: true })).toBe(false);
  });
});

describe('includeUnrefreshed (CIV-4317)', () => {
  it('lets a named, never-refreshed agency through, still never a staged or pending one', () => {
    expect(isReprocessTarget({ shows: 'mac' }, { includeHidden: true, includeUnrefreshed: true })).toBe(true);
    expect(isReprocessTarget({}, { includeUnrefreshed: true })).toBe(true);
    expect(isReprocessTarget({ shows: 'mac', staged: true }, { includeHidden: true, includeUnrefreshed: true })).toBe(false);
    expect(isReprocessTarget({ shows: 'mac', pmtilesPending: true }, { includeHidden: true, includeUnrefreshed: true })).toBe(false);
  });

  it('is dry-run only and needs --only-slug', () => {
    expect(includeUnrefreshedArgError(true, [], false)).toMatch(/--only-slug/);
    expect(includeUnrefreshedArgError(true, ['gost'], true)).toMatch(/--write/);
    expect(includeUnrefreshedArgError(true, ['gost'], false)).toBeNull();
    expect(includeUnrefreshedArgError(false, [], true)).toBeNull();
  });

  it('lets a named dry run build an agency with no live artifacts (the gost proof run refused it at the drop gate)', () => {
    expect(reprocessAllowsMissingLive(true, false)).toBe(true);
    expect(dropGuardRefusal(null, { stops: 10, lines: 2, routes: 2 } as never, { allowDrop: false, allowMissingLive: reprocessAllowsMissingLive(true, false) })).toBeNull();
    expect(reprocessAllowsMissingLive(true, true)).toBe(false);
    expect(reprocessAllowsMissingLive(false, false)).toBe(false);
  });
});

describe('includeHiddenArgError', () => {
  it('requires --only-slug with --include-hidden', () => {
    expect(includeHiddenArgError(true, [])).toMatch(/--only-slug/);
    expect(includeHiddenArgError(true, ['sun-tran'])).toBeNull();
    expect(includeHiddenArgError(false, [])).toBeNull();
  });
});

describe('reprocess and publish read one expiry (#875)', () => {
  const simiZip = async () => {
    // Simi Valley's only archived zip: feed_info ends 20250601, the calendar is a 20301231 placeholder.
    const zip = new JSZip();
    zip.file('feed_info.txt', 'feed_publisher_name,feed_start_date,feed_end_date\nSimi Valley,20230601,20250601\n');
    zip.file('calendar.txt', 'service_id,monday,start_date,end_date\nwk,1,20230601,20301231\n');
    return zip.generateAsync({ type: 'nodebuffer' });
  };

  it('refuses the Simi Valley zip at reprocess on the expiry publish records', async () => {
    const { feedExpiry: calendarEnd, feedInfoEnd } = await peekFeedDates(await simiZip());
    expect(calendarEnd).toBe('20301231');
    const expiry = recordedFeedExpiry(feedInfoEnd, calendarEnd, '20261015');
    expect(expiry).toBe('20250601');
    expect(feedDateRefusal(expiry, '20250601', '20261015')).toMatch(/ended 20250601, before today/);
  });

  it('still accepts a current feed_info under a placeholder calendar', async () => {
    const zip = new JSZip();
    zip.file('feed_info.txt', 'feed_publisher_name,feed_end_date\nX,20270331\n');
    zip.file('calendar.txt', 'service_id,start_date,end_date\nwk,20260101,20500101\n');
    const { feedExpiry: calendarEnd, feedInfoEnd } = await peekFeedDates(await zip.generateAsync({ type: 'nodebuffer' }));
    expect(feedDateRefusal(recordedFeedExpiry(feedInfoEnd, calendarEnd, '20261015'), null, '20261015')).toBeNull();
  });
});

describe('zipFileDate (#1253)', () => {
  it('reads the newest .txt modification date as stored in the zip', async () => {
    const zip = new JSZip();
    zip.file('BUS 27APR26/agency.txt', 'agency_id\n', { date: new Date(Date.UTC(2026, 3, 21, 8, 59)) });
    zip.file('BUS 27APR26/calendar.txt', 'service_id\n', { date: new Date(Date.UTC(2026, 3, 21, 9, 1)) });
    zip.file('readme.md', 'x', { date: new Date(Date.UTC(2026, 9, 1)) });
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect(await zipFileDate(buf, '20261102')).toBe('20260421');
  });
  it('ignores dates after today or before 2000, and a file that is not a zip', async () => {
    const zip = new JSZip();
    zip.file('calendar.txt', 'service_id\n', { date: new Date(Date.UTC(2030, 0, 1)) });
    expect(await zipFileDate(await zip.generateAsync({ type: 'nodebuffer' }), '20261102')).toBeNull();
    expect(await zipFileDate(Buffer.from('not a zip'), '20261102')).toBeNull();
  });
});

describe('newestArchivedZipStem (#1423)', () => {
  const prefix = 'gtfs/archive/dutchess/';
  it('names the newest upload, without .zip', () => {
    const objects = [
      { key: `${prefix}20510930-0123456789abcdef.zip`, lastModified: new Date('2026-10-01') },
      { key: `${prefix}20510930-a4634dda6cc46dcb.zip`, lastModified: new Date('2026-11-02') },
    ];
    expect(newestArchivedZipStem(objects, { lastFeedExpiry: '20510930' }, '20261111')).toBe('20510930-a4634dda6cc46dcb');
  });
  it('is null for an empty archive or an ambiguous pick', () => {
    expect(newestArchivedZipStem([], { lastFeedExpiry: '20510930' })).toBeNull();
    const tied = [
      { key: `${prefix}20510930-0123456789abcdef.zip`, lastModified: null },
      { key: `${prefix}20520101-a4634dda6cc46dcb.zip`, lastModified: null },
    ];
    expect(newestArchivedZipStem(tied, { lastFeedExpiry: '20261231' }, '20261111')).toBeNull();
  });
});
