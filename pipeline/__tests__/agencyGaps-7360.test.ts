import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { byRidesThenTrips, enoughOpened, findGaps, gapNotes, nameKey, readTimetable, type GapConfig, type MdbFeed, type NtdServiceRow } from '../agencyGaps';

const feed = (o: Partial<MdbFeed> & { id: string; provider: string }): MdbFeed => ({
  data_type: 'gtfs', status: 'active', name: '', features: '', 'redirect.id': '', 'location.country_code': 'US', 'location.subdivision_name': 'Texas',
  'location.municipality': 'Springfield', 'urls.direct_download': `https://feeds.example/${o.id}.zip`, 'urls.latest': '', ...o,
});
const ntd = (o: Partial<NtdServiceRow> & { ntd: string; agency: string }): NtdServiceRow => ({ city: 'Springfield', state: 'TX', year: '2025', mode: 'MB', rides: '1000', ...o });
const link = (ntd_id: string, url: string) => ({ ntd_id, weblink: { url } });
const search = (o: Partial<Parameters<typeof findGaps>[0]>) => findGaps({ configs: [], mdb: [], service: [], links: [], ...o });
const ids = (o: Partial<Parameters<typeof findGaps>[0]>) => search(o).gaps.map(g => g.id);

const big: GapConfig = { slug: 'big', officialName: 'Springfield Transit', region: 'Texas', center: [30, -97], feedUrl: 'http://www.Springfield.example/gtfs.zip', ntdId: '60001', mdbFeedUrl: 'https://files.mobilitydatabase.org/mdb-10/latest.zip' };

describe('which agencies Atlas is missing (CIV-7360)', () => {
  it('lists a campus system in the middle of a city Atlas has: where it runs never hides it', () => {
    expect(ids({ configs: [big], mdb: [feed({ id: 'mdb-20', provider: 'Springfield State University Shuttle' })] })).toEqual(['mdb-20']);
  });

  it('leaves out an agency Atlas has by its address, however the address is written', () => {
    expect(ids({ configs: [big], mdb: [feed({ id: 'mdb-21', provider: 'Something Else', 'urls.direct_download': 'https://springfield.example/GTFS.zip/' })] })).toEqual([]);
  });

  it('leaves out an agency Atlas has by id: the database id, one it was moved to, or the federal id', () => {
    expect(ids({ configs: [big], mdb: [feed({ id: 'mdb-10', provider: 'A' }), feed({ id: 'mdb-11', provider: 'B' }), feed({ id: 'mdb-9', provider: 'C', status: 'deprecated', 'redirect.id': 'mdb-10' }), feed({ id: 'mdb-10', provider: 'A', 'redirect.id': 'mdb-11' })] })).toEqual([]);
    expect(ids({ configs: [big], service: [ntd({ ntd: '60001', agency: 'City of Elsewhere' })] })).toEqual([]);
  });

  it('matches a whole name only in the same state, and says it was the name alone', () => {
    const found = search({ configs: [big], mdb: [feed({ id: 'mdb-30', provider: 'Springfield Transit' }), feed({ id: 'mdb-31', provider: 'Springfield Transit', 'location.subdivision_name': 'Illinois' })] });
    expect(found.gaps.map(g => g.id)).toEqual(['mdb-31']);
    expect(found.nameOnly).toEqual([{ id: 'mdb-30', name: 'Springfield Transit', region: 'Texas', slug: 'big' }]);
  });

  it('keeps a city and its county, and a transport department and a transit authority, apart', () => {
    expect(nameKey('City of Milwaukee')).not.toBe(nameKey('Milwaukee County Transit System'));
    expect(nameKey('Rhode Island Department of Transportation')).not.toBe(nameKey('Rhode Island Public Transit Authority'));
  });

  it('never takes a name several agencies share for one of them (BC Transit)', () => {
    const bc = (slug: string, nameQualifier: string): GapConfig => ({ slug, officialName: 'BC Transit', nameQualifier, region: 'British Columbia' });
    const at = { 'location.country_code': 'CA', 'location.subdivision_name': 'British Columbia' };
    expect(ids({ configs: [bc('victoria', 'Victoria'), bc('kelowna', 'Kelowna')], mdb: [
      feed({ id: 'mdb-40', provider: 'BC Transit (Merritt Transit System)', ...at }), feed({ id: 'mdb-41', provider: 'BC Transit Kelowna', ...at }),
    ] })).toEqual(['mdb-40']);
  });

  it('lists one entry for an agency on both lists, with every address and its rides across modes for the latest year', () => {
    const { gaps } = search({
      service: [ntd({ ntd: '60278', agency: 'State University, dba: Aggie Bus', rides: '500' }), ntd({ ntd: '60278', agency: 'State University, dba: Aggie Bus', mode: 'CB', rides: '20' }),
        ntd({ ntd: '60278', agency: 'State University, dba: Aggie Bus', year: '2024', rides: '9000' }), ntd({ ntd: '60278', agency: 'State University, dba: Aggie Bus', mode: 'DR', rides: '7' })],
      links: [link('60278', 'https://a.example/g.zip')], mdb: [feed({ id: 'mdb-50', provider: 'Aggie Bus' })],
    });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ id: 'NTD 60278', name: 'Aggie Bus', ridesAYear: 520, feeds: ['https://a.example/g.zip', 'https://feeds.example/mdb-50.zip'] });
  });

  it("lists another town's file that an agency Atlas has also reports, and says who reports it", () => {
    const { gaps } = search({ configs: [big], service: [ntd({ ntd: '60001', agency: 'Springfield' })], links: [link('60001', 'https://feeds.example/mdb-60.zip')], mdb: [feed({ id: 'mdb-60', provider: 'Shelbyville Trolley' })] });
    expect(gaps).toMatchObject([{ id: 'mdb-60', reportedBy: 'big' }]);
  });

  it('names a second federal reporter with the same file, and a feed left off as on-demand', () => {
    const found = search({ service: [ntd({ ntd: '60020', agency: 'Town', rides: '900' }), ntd({ ntd: '60021', agency: 'Campus', rides: '10' })],
      links: [link('60020', 'https://a.example/g.zip'), link('60021', 'https://a.example/g.zip')], mdb: [feed({ id: 'mdb-80', provider: 'Rural', name: 'Rural Flex' }), feed({ id: 'mdb-81', provider: 'Gone', status: 'inactive' })] });
    expect(found.gaps.map(g => g.id)).toEqual(['NTD 60020']);
    expect(found.sharesFile).toEqual([{ id: 'NTD 60021', name: 'Campus', region: 'Texas', with: 'NTD 60020' }]);
    expect(found.onDemand).toEqual([{ id: 'mdb-80', name: 'Rural', region: 'Texas' }]);
    expect(found.inactive).toBe(1);
  });

  it('skips on-demand, inactive and foreign entries, and those ruled out by id or address on either list', () => {
    const mdb = [feed({ id: 'mdb-70', provider: 'A', name: 'A Flex' }), feed({ id: 'mdb-71', provider: 'B', status: 'inactive' }), feed({ id: 'mdb-72', provider: 'C', 'location.country_code': 'MX' }), feed({ id: 'mdb-73', provider: 'D' })];
    expect(search({ mdb, ruledOut: [{ id: 'mdb-73', name: 'D', reason: 'intercity' }] })).toMatchObject({ gaps: [], ruledOut: 1 });
    expect(ids({ mdb: [mdb[3]], service: [ntd({ ntd: '60009', agency: 'Coach' })], links: [link('60009', mdb[3]['urls.direct_download'])], ruledOut: [{ id: 'NTD 60009', name: 'Coach', reason: 'intercity' }] })).toEqual([]);
    expect(ids({ service: [ntd({ ntd: '60010', agency: 'Taxi', mode: 'DR' })] })).toEqual([]);
  });
});

const zip = async (files: Record<string, string>) => {
  const z = new JSZip();
  for (const [name, text] of Object.entries({
    'agency.txt': 'agency_id,agency_name\n1,A\n', 'routes.txt': 'route_id,route_short_name\nr,1\n', 'trips.txt': 'route_id,service_id,trip_id\nr,wk,a\nr,wk,b\nr,wk,c\n',
    'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\na,08:00:00,08:00:00,s,1\n', 'shapes.txt': 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nx,1,1,1\n', ...files,
  })) z.file(name, text);
  return z.generateAsync({ type: 'nodebuffer' });
};
const calendar = (start: string, end: string) => ({ 'calendar.txt': `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nwk,1,1,1,1,1,0,0,${start},${end}\n` });

describe('opening a timetable (CIV-7360)', () => {
  const today = '20261225';

  it('reads a running timetable', async () => {
    const read = await readTimetable(await zip(calendar('20260901', '20270601')), today);
    expect(read).toEqual({ routes: 1, weekdayTrips: 3, busiestDay: 3, ends: '20270601', current: true, hasRouteLines: true, repeatsTrips: false });
    expect(gapNotes({}, 'https://a.example/g.zip', read, today)).toEqual([]);
  });

  it('reads an ended one as not current, and one that starts in summer as current', async () => {
    expect((await readTimetable(await zip(calendar('20260101', '20261224')), today)).current).toBe(false);
    expect(await readTimetable(await zip(calendar('20270601', '20270901')), today)).toMatchObject({ current: true, weekdayTrips: 0, busiestDay: 3 });
  });

  it('says what to check first', async () => {
    const read = await readTimetable(await zip({ ...calendar('20260901', '20261231'), 'shapes.txt': 'shape_id\n', 'trips.txt': 'route_id,service_id,trip_id\nr,wk,a\n' }), today);
    expect(gapNotes({ reportedBy: 'big' }, 'https://s3.amazonaws.com/datatools-511ny/public/x.zip', read, today)).toHaveLength(5);
  });

  it('never calls a line written as frequencies "two or fewer trips a day"', async () => {
    const read = await readTimetable(await zip({ ...calendar('20260901', '20270601'), 'trips.txt': 'route_id,service_id,trip_id\nr,wk,a\n', 'frequencies.txt': 'trip_id,start_time,end_time,headway_secs\na,06:00:00,22:00:00,600\n' }), today);
    expect(gapNotes({}, 'https://a.example/g.zip', read, today)).toEqual(['some trips are written as frequencies: it runs more than counted']);
  });

  it('keeps the old list when most addresses fail, as when the network is down', () => {
    expect(enoughOpened(700, 700)).toBe(false);
    expect(enoughOpened(700, 200)).toBe(true);
    expect(enoughOpened(0, 0)).toBe(true);
  });

  it('refuses a page that is not a timetable', async () => {
    await expect(readTimetable(Buffer.from('<html>'), today)).rejects.toThrow('not a zip');
  });

  it('ranks by yearly rides, then by weekday trips where there is no federal figure', () => {
    const rows = [{ name: 'c', ridesAYear: null, weekdayTrips: 5 }, { name: 'a', ridesAYear: 10, weekdayTrips: 1 }, { name: 'b', ridesAYear: 900, weekdayTrips: 1 }, { name: 'd', ridesAYear: null, weekdayTrips: 50 }];
    expect(rows.sort(byRidesThenTrips).map(r => r.name)).toEqual(['b', 'a', 'd', 'c']);
  });
});
