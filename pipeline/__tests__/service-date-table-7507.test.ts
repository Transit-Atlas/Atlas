/** CIV-7507: which ordinary day each date runs, read from the timetable's own calendar: nothing, its Sunday, or its weekday with one route changed. */
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { agencyProcessOptions } from '../agencyFeeds.js';
import { SETTINGS_READ, agencyServiceDates } from '../serviceDateTable.js';
import { dateServiceOf, type AgencyServiceDates } from '../../shared/serviceDates.js';

const csv = (rows: string[]) => rows.join('\r\n');
interface Feed { calendar?: string[]; dates?: string[]; trips: Array<[route: string, service: string, starts: string[]]>; frequencies?: string[]; quoted?: boolean }
async function feed({ calendar = [], dates = [], trips, frequencies, quoted }: Feed): Promise<Buffer> {
  const zip = new JSZip(), all = trips.flatMap(([route, service, starts]) => starts.map((at, i) => ({ route, service, at, id: `${route}-${service}-${i}` })));
  zip.file('agency.txt', csv(['agency_id,agency_name', 'x,X']));
  zip.file('routes.txt', csv(['route_id,agency_id,route_short_name,route_long_name,route_type', ...[...new Set(trips.map(t => t[0]))].map(r => `id${r},x,${r},Route ${r},3`)]));
  zip.file('trips.txt', csv(['route_id,service_id,trip_id,direction_id,trip_headsign', ...all.map(t => `id${t.route},${t.service},${t.id},0,Downtown`)]));
  zip.file('stop_times.txt', csv(['\uFEFFtrip_id,arrival_time,departure_time,stop_id,stop_sequence', ...all.flatMap(t => [`${quoted ? `"${t.id}"` : t.id},${t.at}:00,${t.at}:00,a,1`, `${t.id},,,b,2`, `${t.id},25:10:00,25:10:00,c,3`])]));
  zip.file('calendar.txt', csv(['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date', ...calendar]));
  zip.file('calendar_dates.txt', csv(['service_id,date,exception_type', ...dates]));
  if (frequencies) zip.file('frequencies.txt', csv(['trip_id,start_time,end_time,headway_secs', ...frequencies]));
  return zip.generateAsync({ type: 'nodebuffer' });
}
const READ = { Weekday: '20261207', Saturday: '20261212', Sunday: '20261213' };
const RUNS = { calendar: ['wk,1,1,1,1,1,0,0,20261201,20270228', 'su,0,0,0,0,0,0,1,20261201,20270228'], trips: [['1', 'wk', ['06:00', '07:00', '08:00']], ['2', 'wk', ['06:30', '07:30']], ['3', 'wk', ['09:00']], ['1', 'su', ['09:00', '11:00']]] as Feed['trips'] };
const made = async (f: Feed, agency = {}, days = 14) => agencyServiceDates([await feed(f)], agency, READ, '20261221', days);
const on = (a: AgencyServiceDates, ymd: string) => dateServiceOf({ from: '20261221', days: a.dates.length, agencies: { x: a } }, 'x', ymd);

describe('what a date runs', () => {
  it('nothing on a holiday the file takes out, and the ordinary day either side', async () => {
    const a = await made({ ...RUNS, dates: ['wk,20261225,2'] });
    expect(on(a, '20261225')).toMatchObject({ kind: 'none', own: 'Weekday' });
    expect(on(a, '20261224')).toMatchObject({ kind: 'runs', day: 'Weekday', other: false, differs: [] });
    expect(on(a, '20261227')).toMatchObject({ kind: 'runs', day: 'Sunday', differs: [] });
  });
  it('a day with no service of its own kind is that ordinary day, not a holiday', async () => {
    expect(on(await made(RUNS), '20261226')).toMatchObject({ kind: 'runs', own: 'Saturday', day: 'Saturday', differs: [] });
  });
  it('its Sunday, whether by the same service or another with the same trips', async () => {
    const same = await made({ ...RUNS, dates: ['wk,20261225,2', 'su,20261225,1'] });
    expect(on(same, '20261225')).toMatchObject({ kind: 'runs', day: 'Sunday', other: false, differs: [] });
    const copy = await made({ ...RUNS, trips: [...RUNS.trips, ['1', 'hol', ['09:00', '11:00']]], dates: ['wk,20261225,2', 'hol,20261225,1'] });
    expect(on(copy, '20261225')).toMatchObject({ kind: 'runs', day: 'Sunday', other: false, differs: [] });
  });
  it('names the one route that differs, by trips or by its first and last', async () => {
    const more = await made({ ...RUNS, trips: [...RUNS.trips, ['1', 'fri', ['22:00']]], dates: ['fri,20261225,1'] });
    expect(on(more, '20261225')).toMatchObject({ kind: 'runs', day: 'Weekday', other: false, differs: [{ name: '1', ids: ['id1'], trips: 4, last: 1320, ordinary: { trips: 3, last: 480 } }] });
    const later = await made({ ...RUNS, trips: [...RUNS.trips.slice(1), ['1', 'wk2', ['06:00', '07:00', '08:00']], ['1', 'hol', ['10:00', '11:00', '12:00']]], calendar: [...RUNS.calendar, 'wk2,1,1,1,1,1,0,0,20261201,20270228'], dates: ['wk2,20261225,2', 'hol,20261225,1'] });
    expect(on(later, '20261225')).toMatchObject({ day: 'Weekday', differs: [{ name: '1', trips: 3, first: 600, ordinary: { trips: 3, first: 360 } }] });
  });
  it("leaves out the weekday buses an agency's setting takes off Saturday (Duke's C1)", async () => {
    const a = await made({
      calendar: ['ts,0,1,1,1,1,1,0,20261201,20270228', 'sat,0,0,0,0,0,1,0,20261201,20270228', 'ex,0,0,0,0,0,0,0,20261201,20270228'], dates: ['ex,20261226,1'],
      trips: [['1', 'ts', ['07:00']], ['1', 'sat', ['07:00']], ['1', 'ex', ['23:00']], ['2', 'sat', ['09:00']], ['3', 'sat', ['09:00']]],
      frequencies: ['1-ts-0,07:00:00,19:00:00,600', '1-sat-0,07:00:00,19:00:00,3600'],
    }, { saturdayEntriesLeftOut: [{ route: 'id1', service: 'ts', besideService: 'sat', startsFrom: '06:00:00', besideFrom: '07:00:00' }] });
    // 12 of Saturday's own and the one extra bus; the 72 of the Tuesday to Saturday service aren't counted.
    expect(on(a, '20261226')).toMatchObject({ day: 'Saturday', differs: [{ name: '1', trips: 13, ordinary: { trips: 12 } }] });
  });
  it('CIV-8116: reads "every N minutes" rows as the trip counts do: overlapping rows once, and a bus the file also lists once', async () => {
    const calendar = ['wk,1,1,1,1,1,0,0,20261201,20270228', 'ex,0,0,0,0,0,0,0,20261201,20270228'], dates = ['ex,20261225,1'];
    const extra = ['1', 'ex', ['23:00']] as [string, string, string[]], others = [['2', 'wk', ['06:30']], ['3', 'wk', ['09:00']]] as Feed['trips'];
    const overlapping = await made({ calendar, dates, trips: [['1', 'wk', ['07:00']], extra, ...others], frequencies: ['1-wk-0,07:00:00,19:00:00,600', '1-wk-0,07:00:00,19:00:00,600'] });
    expect(on(overlapping, '20261225')).toMatchObject({ day: 'Weekday', differs: [{ name: '1', trips: 73, first: 420, last: 1380, ordinary: { trips: 72, first: 420, last: 1130 } }] });
    const listed = await made({ calendar, dates, trips: [['1', 'wk', ['07:00', '07:00', '08:00', '09:00']], extra, ...others], frequencies: ['1-wk-0,07:00:00,10:00:00,3600'] });
    expect(on(listed, '20261225')).toMatchObject({ differs: [{ name: '1', trips: 4, ordinary: { trips: 3 } }] });
  });
  it('a route with no trips that date', async () => {
    const a = await made({ ...RUNS, calendar: [...RUNS.calendar, 'sch,1,1,1,1,1,0,0,20261201,20270228'], trips: [...RUNS.trips, ['S', 'sch', ['08:10']]], dates: ['sch,20261225,2'] });
    expect(on(a, '20261225')).toMatchObject({ day: 'Weekday', differs: [{ name: 'S', trips: 0, first: null }] });
  });
  it('something else, against the ordinary day, where most routes differ', async () => {
    const a = await made({ ...RUNS, trips: [...RUNS.trips, ['1', 'hol', ['12:00']], ['2', 'hol', ['12:00']], ['3', 'hol', ['12:00']]], dates: ['wk,20261225,2', 'hol,20261225,1'] });
    expect(on(a, '20261225')).toMatchObject({ kind: 'runs', day: 'Weekday', other: true });
  });
  it('can\'t tell past the file\'s last date, never "nothing"', async () => {
    const a = await made({ ...RUNS, calendar: RUNS.calendar.map(c => c.replace('20270228', '20261224')) });
    expect(on(a, '20261225')).toEqual({ kind: 'unknown', date: '20261225', own: 'Weekday', ended: '20261224' });
    expect(on(a, '20261224')).toMatchObject({ kind: 'runs' });
  });
  it('can\'t tell with no table, no entry, or a date outside it', async () => {
    const a = await made(RUNS);
    expect(on(a, '20270301')).toEqual({ kind: 'unknown', date: '20270301', own: 'Weekday' });
    expect(dateServiceOf(null, 'x', '20261225').kind).toBe('unknown');
  });
  it('counts only the agency\'s own routes, and reads quoted ids', async () => {
    const a = await made({ ...RUNS, quoted: true, trips: [...RUNS.trips, ['9', 'fri', ['22:00']]], dates: ['fri,20261225,1'] }, { excludeRouteShortNames: ['9'] });
    expect(on(a, '20261225')).toMatchObject({ day: 'Weekday', differs: [] });
  });
  it('keeps a train line and a bus route apart where both files number them the same (NJ Transit)', async () => {
    const url = 'https://example.org/rail.zip';
    const bus = await feed(RUNS), rail = await feed({ ...RUNS, trips: [['1', 'wk', ['05:00', '05:30']], ['1', 'hol', ['12:00']]], dates: ['wk,20261225,2', 'hol,20261225,1'] });
    const a = await agencyServiceDates([bus, rail], { supplementalFeedUrls: [url], supplementalIdPrefixes: { [url]: 'rail:' } }, READ, '20261221', 14);
    expect(on(a, '20261225')).toMatchObject({ kind: 'runs', day: 'Weekday', other: false, differs: [{ ids: ['rail:id1'], trips: 1, ordinary: { trips: 2 } }] });
  });
  it('lists a route Atlas gives that the file has no id for, and uses the names Atlas gives', async () => {
    const a = await agencyServiceDates([await feed({ ...RUNS, trips: [...RUNS.trips, ['1', 'fri', ['22:00']]], dates: ['fri,20261225,1'] })], {}, READ, '20261221', 14, [['id1', 'Red'], ['id2~GREEN', 'Green']]);
    expect(on(a, '20261225')).toMatchObject({ unmatched: ['id2~GREEN'], differs: [{ name: 'Red', ids: ['id1'] }] });
  });
  it('every setting the pipeline reads a feed with is either applied here or known not to matter', () => {
    const HARMLESS = new Set([
      // Names, destinations, stops and shapes.
      'slug', 'preprocess', 'routeNumberFromLongName', 'headsignFromLastStop', 'headsignFromLongName', 'headsignFromSameStops', 'keepBlankDirections', 'directionsFromSigns', 'lastOpenStopNames', 'stopIdsFromCodes', 'stopRenames', 'stopCoordinateFixes', 'headsignRenames', 'branchEnds',
      'mergeEquivalentShapeVariants', 'mergeEquivalentShapeVariantsAllModes', 'mergeEquivalentShapeVariantsRouteTypes', 'fullRouteShapes', 'keepLongShapeJumps', 'borrowedShapesArchive', 'skipClusteredJumpRepair', 'poolSingleTripShapes', 'mergeIdenticalShapeIds',
      // The same on every date the trip runs, or a route whose new ids are listed as unmatched (routeSplits).
      'stopTimeFixes', 'tripSplits', 'routeSplits',
      // Only for the routes in joinSplitTripRoutes, whose counts are marked as unsure.
      'joinSplitTripWaits',
      // How the figures are read, and what the card says.
      'bookingRequiredRoutes', 'secondsRoutes', 'correctionNotices', 'refStopOverrides', 'branchReadCorrections', 'endTailRows', 'quietTails', 'firstStopPeriods', 'branchLinesUnderNoNumberTrunk', 'sharedLineNamesBranches', 'stopValuesOwnDestination', 'unratedTieMoreTrips',
      'unratedPatternStopRoutes', 'convergingOriginRows', 'originOwnTripRows', 'mainStretchByVisits', 'endSectionRows', 'bareEndTimes', 'sameNameRoutes', 'skipBlockTripHeadways', 'manualBaseFare', 'force',
      // Which week the figures come from: the table reads each date for itself.
      'referenceDateFromRunDate', 'anchorWeekWhenRoutesDrop', 'riderWeek', 'runningWeek', 'region',
    ]);
    const settings = Object.keys(agencyProcessOptions({ slug: 'x', onlyRouteShortNames: ['1'] } as never));
    expect(settings.length).toBeGreaterThan(40);
    expect(settings.filter(k => !HARMLESS.has(k) && !(SETTINGS_READ as readonly string[]).includes(k))).toEqual([]);
  });
});
