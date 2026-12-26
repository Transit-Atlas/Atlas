import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  dropCoincidentTemplateDepartures,
  expandTripFrequencyOffsets,
  firstVisitStopTimes,
  frequencyDepartureCounts,
  isStretchedBlockTrip,
  windowsRepeatedByTimetable,
} from '../frequencyTemplates';
import { processGtfsBuffer } from '../process-core';
import { clemsonGoldFixtureZip, cueBusFixtureZip, hm, L_SCHEDULED, L_WINDOWS, m, M_SCHEDULED, M_WINDOWS, ugaFixtureZip } from './frequencyFixtures';

// Fixtures below copy window rows, headways and departure times from the archived feeds:
// uga 20260911.zip (routes 5738 M Milledge, 5746 L Eastside) and the published
// grand-junction zip (route R1, trip RT1). Stop lists are shortened.

// grand-junction R1 (trip RT1, exact_times=1): one hourly loop that leaves S87 at :15 and
// comes back to S87 at :05 of the next hour.
function grandJunctionFixtureZip(): JSZip {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Loop Transit,https://example.test,America/Denver\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nR1,1,Airport,3\n');
  zip.file('stops.txt', [
    'stop_id,stop_name,stop_lat,stop_lon',
    'S87,Transfer Center,39.07,-108.56', 'S166,North,39.09,-108.55', 'S142,Airport,39.12,-108.53', 'S139,Return,39.10,-108.54',
  ].join('\n') + '\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,0,0,20250101,20271231\n');
  zip.file('shapes.txt', [
    'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence',
    'RT1,39.07,-108.56,1', 'RT1,39.09,-108.55,2', 'RT1,39.12,-108.53,3', 'RT1,39.10,-108.54,4', 'RT1,39.07,-108.56,5',
  ].join('\n') + '\n');
  zip.file('trips.txt', 'route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\nR1,WD,RT1,Airport,0,RT1\n');
  zip.file('stop_times.txt', [
    'trip_id,arrival_time,departure_time,stop_id,stop_sequence',
    'RT1,05:15:00,05:15:00,S87,1', 'RT1,05:25:00,05:25:00,S166,13', 'RT1,05:35:00,05:35:00,S142,24',
    'RT1,05:45:00,05:45:00,S139,34', 'RT1,06:05:00,06:05:00,S87,60',
  ].join('\n') + '\n');
  zip.file('frequencies.txt', 'trip_id,start_time,end_time,headway_secs,exact_times\nRT1,5:15:00,20:05:00,3600,1\n');
  return zip;
}

async function weekdayRoutes(zip: JSZip, slug: string) {
  const result = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug });
  const features = JSON.parse(result.geojson).features.filter((feature: any) => feature.properties.day === 'Weekday');
  return (shortName: string) => features.filter((feature: any) => feature.properties.routeShortName === shortName).map((feature: any) => feature.properties);
}

describe('expandTripFrequencyOffsets (#711)', () => {
  it('does not stack a second window set over the same hours', () => {
    const windows = M_WINDOWS.map(([start, end, secs]) => ({ start: m(start), end: m(end), headwayMinutes: secs / 60 }));
    const departures = expandTripFrequencyOffsets(0, windows).sort((a, b) => a - b);
    const midday = departures.filter(t => t >= m('09:00') && t < m('15:00'));
    const gaps = midday.slice(1).map((t, i) => t - midday[i]);
    expect(gaps.every(gap => gap === 18)).toBe(true);
  });

  it('keeps back-to-back and after-midnight rows on one trip', () => {
    // uga trip 1152800 (C-N): 18:30-25:00 every 1000 s, then 01:00-02:30 and 02:30-03:00.
    const windows = [
      { start: m('18:30'), end: m('25:00'), headwayMinutes: 1000 / 60 },
      { start: m('01:00'), end: m('02:30'), headwayMinutes: 25 },
      { start: m('02:30'), end: m('03:00'), headwayMinutes: 50 },
    ];
    const offsets = expandTripFrequencyOffsets(0, windows);
    expect(offsets.filter(t => t >= m('18:30'))).toHaveLength(24);
    expect(offsets.filter(t => t < m('03:00'))).toEqual([m('01:00'), m('01:25'), m('01:50'), m('02:15'), m('02:30')]);
  });
});

describe('windowsRepeatedByTimetable (#711)', () => {
  const toWindow = ([start, end, secs]: [string, string, number]) => ({ start: m(start), end: m(end), headwayMinutes: secs / 60 });

  it('drops the windows a matching timetable already lists', () => {
    const windows = M_WINDOWS.slice(0, 3).map(toWindow);
    const repeated = windowsRepeatedByTimetable([{ windows, departures: 33 }], M_SCHEDULED.map(m));
    expect([...repeated]).toEqual(windows);
  });

  it('keeps a window the timetable never reaches', () => {
    const daytime = M_WINDOWS.slice(0, 3).map(toWindow);
    const evening = toWindow(['19:00', '22:00', 1800]);
    const repeated = windowsRepeatedByTimetable([{ windows: [...daytime, evening], departures: 39 }], M_SCHEDULED.map(m));
    expect(repeated.has(evening)).toBe(false);
    expect(daytime.every(window => repeated.has(window))).toBe(true);
  });

  it('keeps a frequency block that only has a few scheduled extras inside it', () => {
    // terrebonne-parish 21: scheduled trips at 12:02, 16:16 and 17:50 next to ~40 frequency departures.
    const windows = [toWindow(['16:09', '16:28', 840]), toWindow(['06:20', '08:31', 840])];
    expect(windowsRepeatedByTimetable([{ windows, departures: 40 }], [m('12:02'), m('16:16'), m('17:50')]).size).toBe(0);
  });
});

describe('firstVisitStopTimes (#712)', () => {
  it('keeps the first visit of a stop a loop passes twice, in stop_sequence order', () => {
    const visits = firstVisitStopTimes([
      { stop_id: 'S87', stop_sequence: '60' },
      { stop_id: 'S166', stop_sequence: '13' },
      { stop_id: 'S87', stop_sequence: '1' },
    ]);
    expect(visits.map(v => `${v.stop_id}:${v.stop_sequence}`)).toEqual(['S87:1', 'S166:13']);
  });
});

describe('processGtfsBuffer frequency dedupe on real feed patterns', () => {
  it('uses the timetable, not timetable plus template, for uga M Milledge and L Eastside (#711)', async () => {
    const route = await weekdayRoutes(ugaFixtureZip(), 'campus-transit');
    const [milledge] = route('M');
    expect(milledge.headway).toBe(15);
    expect(milledge.headwayByPeriod?.midday).toBe(15);
    expect(Object.values(milledge.stopHeadways ?? {}).every(hw => (hw as number) >= 15)).toBe(true);
    const [eastside] = route('L');
    expect(eastside.headway).toBe(23);
    expect(eastside.headwayByPeriod?.midday).toBe(23);
  });

  it('expands overlapping window sets on one template trip only once (#711)', async () => {
    const route = await weekdayRoutes(ugaFixtureZip(), 'campus-transit');
    const [template] = route('T');
    expect(template.headway).toBe(18);
    expect(template.headwayByPeriod?.midday).toBe(18);
  });

  it('keeps a template window outside the timetable hours (#711)', async () => {
    const route = await weekdayRoutes(ugaFixtureZip(), 'campus-transit');
    const [evening] = route('E');
    expect(evening.headwayByPeriod?.midday).toBe(15);
    expect(evening.headwayByPeriod?.evening).toBe(30);
    expect(evening.stopPeriodHeadways?.e1?.evening).toBe(30);
  });

  it('does not count a template trip\'s literal 00:00 stop_times as late-night service (#721)', async () => {
    // uga writes each template at 00:00 (M Milledge 1119047: 00:00-00:35). M's real service
    // ends with the 18:00 trip, and the template-only route T's windows end at 18:30.
    const route = await weekdayRoutes(ugaFixtureZip(), 'campus-transit');
    for (const shortName of ['M', 'T']) {
      const [feature] = route(shortName);
      expect(feature.periodCoverageHeadway?.late ?? null).toBeNull();
      expect(feature.periodCoverageHeadway?.overnight ?? null).toBeNull();
      expect(feature.headwayByPeriod?.midday).toBe(shortName === 'M' ? 15 : 18);
    }
  });

  it('counts an hourly loop once per stop, not at both visits (#712)', async () => {
    const route = await weekdayRoutes(grandJunctionFixtureZip(), 'loop-transit');
    const [loop] = route('1');
    expect(loop.headway).toBe(60);
    expect(loop.headwayByPeriod).toMatchObject({ midday: 60, pmPeak: 60 });
    expect(loop.stopHeadways?.S87).toBe(60);
  });
});

describe('dropCoincidentTemplateDepartures (#711)', () => {
  it('drops a block that restarts on top of another block, keeps an offset one', () => {
    const cycle = 1213 / 60;
    const run = (first: number, end: number) => {
      const offsets: number[] = [];
      for (let t = first; t < end; t += cycle) offsets.push(t - first);
      return { first, offsets };
    };
    const [gold1, gold2, gold3] = dropCoincidentTemplateDepartures([
      run(m('07:00'), m('18:07')), run(m('07:15'), m('13:45')), run(m('13:45'), m('17:52')),
    ]);
    expect(gold1).toHaveLength(33);
    expect(gold2).toHaveLength(20);
    expect(gold3).toEqual([]);
  });
});

describe('processGtfsBuffer stacked TransLoc blocks (#711)', () => {
  it('gives clemson-cat Gold its two-bus service, not 5 midday and 1 in the afternoon', async () => {
    const route = await weekdayRoutes(clemsonGoldFixtureZip(), 'clemson-cat');
    const [gold] = route('Gold');
    // Hand count at TL-301: Gold_01 + Gold_02 alternate 15/5 min gaps until 13:45, then the
    // afternoon has one bus every 20.2 min (Gold_03 is Gold_01's departure again).
    expect(gold.stopPeriodHeadways?.['TL-301']).toMatchObject({ amPeak: 15, midday: 15, pmPeak: 20 });
    expect(gold.minStopHeadway).toBeGreaterThanOrEqual(15);
  });
});

describe('processGtfsBuffer single-trip rows next to a timetable (#721)', () => {
  it('keeps cue-bus TL-2\'s 05:50 trip whose row holds the 06:00 timetable start', async () => {
    const route = await weekdayRoutes(cueBusFixtureZip(), 'cue-bus');
    const [line] = route('Gold');
    // Terminal departures 06:21 (the 05:50 trip), 06:31, 07:01, 07:38, 08:08, 08:45 in the AM
    // peak: gaps 10/30/37/30/37, median 30. Losing the 05:50 trip gives 34.
    expect(line.headwayByPeriod?.amPeak).toBe(30);
  });
});

// waco 20501231 zip, route TL-56 (#9 South Terrace), trip TL-2634, service TL-82 (Mon-Fri):
// one TransLoc block trip timed only at its first stop (05:00) and last stop (19:15), with
// frequencies 05:00-19:15 every 2807 s. Stop list shortened; the untimed stops stay untimed.
const WACO_STOPS: Array<[string, number, string, number, number]> = [
  ['TL-254', 1, '05:00:00', 31.55195, -97.13303], ['TL-258', 50, '', 31.54891, -97.12274],
  ['TL-262', 90, '', 31.53019, -97.11363], ['TL-268', 150, '', 31.4962, -97.15132],
  ['TL-281', 280, '19:15:00', 31.54718, -97.12572],
];

function wacoSouthTerraceFixtureZip(): JSZip {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Waco Transit,https://example.test,America/Chicago\n');
  zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nTL-56,9,South Terrace,3\n');
  zip.file('stops.txt', ['stop_id,stop_name,stop_lat,stop_lon', ...WACO_STOPS.map(([id, , , lat, lon]) => `${id},${id},${lat},${lon}`)].join('\n') + '\n');
  zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nTL-82,1,1,1,1,1,0,0,20250626,20501230\n');
  zip.file('shapes.txt', ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', ...WACO_STOPS.map(([, , , lat, lon], i) => `TL-56,${lat},${lon},${i + 1}`)].join('\n') + '\n');
  zip.file('trips.txt', 'route_id,service_id,trip_id,trip_headsign,direction_id,shape_id\nTL-56,TL-82,TL-2634,S 8th ST,0,TL-56\n');
  zip.file('stop_times.txt', ['trip_id,arrival_time,departure_time,stop_id,stop_sequence', ...WACO_STOPS.map(([id, seq, time]) => `TL-2634,${time},${time},${id},${seq}`)].join('\n') + '\n');
  zip.file('frequencies.txt', 'trip_id,start_time,end_time,headway_secs\nTL-2634,05:00:00,19:15:00,2807\n');
  return zip;
}

describe('processGtfsBuffer stretched TransLoc block trips (#722)', () => {
  it('keeps waco TL-56 daytime service at every stop, not shifted into the night', async () => {
    const route = await weekdayRoutes(wacoSouthTerraceFixtureZip(), 'waco');
    const [southTerrace] = route('9');
    // Hand count: 19 departures, 05:00 to 19:02, every 46.8 min. Nothing after 19:15, so the
    // evening has one bus (19:02, then a 238-min wait to 23:00) and late has none; the 05:00
    // first bus is the day's own start-up trip, not night service, so overnight has none (CIV-1764).
    expect(southTerrace.headwayByPeriod).toMatchObject({ amPeak: 47, midday: 47, pmPeak: 47 });
    expect(southTerrace.headwayByPeriod?.late ?? null).toBeNull();
    expect(southTerrace.periodCoverageHeadway).toMatchObject({ amPeak: 47, midday: 47, pmPeak: 47, evening: 238 });
    expect(southTerrace.periodCoverageHeadway?.overnight ?? null).toBeNull();
    expect(southTerrace.periodCoverageHeadway?.late ?? null).toBeNull();
    expect(southTerrace.stopPeriodHeadways?.['TL-281']).toMatchObject({ amPeak: 47, midday: 47, pmPeak: 47 });
  });
});

describe('isStretchedBlockTrip (#722)', () => {
  const stops = (times: string[]) => times.map((time, i) => ({ stop_sequence: String(i + 1), departure_time: time, arrival_time: time }));
  const window = (start: string, end: string, secs: number) => ({ start: m(start), end: m(end), headwayMinutes: secs / 60 });

  it('matches a TransLoc block timed only at its start and end', () => {
    expect(isStretchedBlockTrip(stops(['05:00:00', '', '', '19:15:00']), [window('05:00', '19:15', 2807)])).toBe(true);
  });

  it('leaves a real trip alone even when its run time equals its window', () => {
    // Every stop timed: a 60-min trip with a 06:00-07:00 window every 10 min is real run-time data.
    expect(isStretchedBlockTrip(stops(['06:00:00', '06:20:00', '06:40:00', '07:00:00']), [window('06:00', '07:00', 600)])).toBe(false);
    // Only the ends timed, but the stops between are real and the window does not match.
    expect(isStretchedBlockTrip(stops(['00:00:00', '', '00:45:00']), [window('07:00', '18:30', 1350)])).toBe(false);
  });

  it('leaves a single-trip row to the #702 rule', () => {
    // waco TL-2533: 18:38-19:30 every 3005 s, two departures.
    expect(isStretchedBlockTrip(stops(['18:38:00', '', '19:30:00']), [window('18:38', '19:30', 3005)])).toBe(false);
  });
});

describe('frequencyDepartureCounts (#723)', () => {
  const stops = (tripId: string, first: string, last: string) => [
    { trip_id: tripId, departure_time: first, arrival_time: first },
    { trip_id: tripId, departure_time: last, arrival_time: last },
  ];

  it('counts a single-trip window once instead of expanding it', () => {
    // 08:00-08:40 row for a trip that runs 08:00-08:40, headway 20 min: one bus, not two.
    const counts = frequencyDepartureCounts(
      [{ trip_id: 't1', start_time: '08:00:00', end_time: '08:40:00', headway_secs: '1200' }],
      stops('t1', '08:00:00', '08:40:00'),
    );
    expect(counts.get('t1')).toBe(1);
  });

  it('still counts a genuine all-day window in full and dedupes a repeated row', () => {
    const counts = frequencyDepartureCounts(
      [
        { trip_id: 't2', start_time: '06:00:00', end_time: '10:00:00', headway_secs: '600' },
        { trip_id: 't2', start_time: '06:00:00', end_time: '10:00:00', headway_secs: '600' },
      ],
      stops('t2', '06:00:00', '06:30:00'),
    );
    expect(counts.get('t2')).toBe(24);
  });

  it('leaves out trips with no valid window', () => {
    expect(frequencyDepartureCounts([{ trip_id: 't3', start_time: '08:00:00', end_time: '09:00:00', headway_secs: '30' }], []).has('t3')).toBe(false);
  });
});
