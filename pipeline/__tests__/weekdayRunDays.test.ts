import { describe, expect, it } from 'vitest';
import { weekdayRunDaysByRouteDir } from '../weekdayRunDays';

// CIV-6368: the dry run of the "Thu–Fri only" label named full-week routes as part-week. Each case below is one of them.
const cal = (service_id: string, days: string, start_date = '20260101', end_date = '20271231') => {
  const [monday, tuesday, wednesday, thursday, friday] = days.split('').map(c => (c === '1' ? '1' : '0'));
  return { service_id, monday, tuesday, wednesday, thursday, friday, saturday: '0', sunday: '0', start_date, end_date };
};
const trip = (route_id: string, service_id: string, trip_id = `${route_id}-${service_id}`) => ({ route_id, service_id, trip_id, direction_id: '0' });

describe('the weekdays a part-week route runs, read over the coming weeks (CIV-6368)', () => {
  it('a weekday with a single trip is a day it runs (CCTA 344: Mon–Fri, one Wednesday trip)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('mtthf', '11011'), cal('wed', '00100')],
      calendarDates: [],
      trips: [trip('344', 'mtthf', 'a'), trip('344', 'mtthf', 'b'), trip('344', 'wed', 'c')],
    } as never, '20261214');
    expect(days.get('344::0')).toBeUndefined();
  });
  it('a holiday in the week read does not drop that day (Tue/Thu route, Christmas Thursday removed)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('tt', '01010')],
      calendarDates: [{ service_id: 'tt', date: '20261224', exception_type: '2' }],
      trips: [trip('13', 'tt')],
    } as never, '20261221');
    expect(days.get('13::0')).toEqual({ weekdayDays: ['Tuesday', 'Thursday'] });
  });
  it('a route running only two weeks gets no label (TTC 400: Dec 21 to Jan 3)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('hol', '10110', '20261221', '20270103')],
      calendarDates: [],
      trips: [trip('400', 'hol')],
    } as never, '20261214');
    expect(days.get('400::0')).toBeUndefined();
  });
  it('a semester\'s last week does not label a Mon–Fri route (Cata 33: Mon–Tue that week, Mon–Fri after)', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('fallend', '11000', '20261214', '20261218'), cal('spring', '11111', '20261221', '20270531')],
      calendarDates: [],
      trips: [trip('33', 'fallend'), trip('33', 'spring')],
    } as never, '20261214');
    expect(days.get('33::0')).toBeUndefined();
  });
  it('a feed with no Fridays for a month is no Mon–Thu route (Westmoreland: Fridays back on February 5)', () => {
    const days = weekdayRunDaysByRouteDir({ calendar: [cal('gap', '11110', '20261221', '20270131'), cal('full', '11111', '20270201', '20271231')], calendarDates: [],
      trips: [trip('14', 'gap'), trip('14', 'full')] } as never, '20261221');
    expect(days.get('14::0')).toBeUndefined();
  });
  it('a day moved in the two holiday weeks keeps the label (Emery Go-Round Hollis: Thursdays then, Fridays after)', () => {
    const days = weekdayRunDaysByRouteDir({ calendar: [cal('hol', '00010', '20261221', '20270103'), cal('fri', '00001', '20270104', '20271231')], calendarDates: [],
      trips: [trip('H', 'hol'), trip('H', 'fri')] } as never, '20261221');
    expect(days.get('H::0')).toEqual({ weekdayDays: ['Friday'] });
  });
  it('a Friday-only route reads Friday', () => {
    const days = weekdayRunDaysByRouteDir({ calendar: [cal('fri', '00001')], calendarDates: [], trips: [trip('2', 'fri')] } as never, '20261214');
    expect(days.get('2::0')).toEqual({ weekdayDays: ['Friday'] });
  });

  // CIV-6757: RTC 907 runs Fridays and Saturdays; "Fri only" left its Saturdays out.
  const weekend = (service_id: string, saturday: string, sunday: string, start?: string, end?: string) => ({ ...cal(service_id, '00000', start, end), saturday, sunday });
  it('a Friday and Saturday route names both (RTC 907), though one direction alone runs Saturdays', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('fri', '00001'), weekend('sat', '1', '0')], calendarDates: [],
      trips: [trip('907', 'fri'), { ...trip('907', 'fri', 'b'), direction_id: '1' }, { ...trip('907', 'sat'), direction_id: '1' }],
    } as never, '20261214');
    expect(days.get('907::0')).toEqual({ weekdayDays: ['Friday'], weekendDays: ['Saturday'] });
    expect(days.get('907::1')).toEqual({ weekdayDays: ['Friday'], weekendDays: ['Saturday'] });
  });
  it('a weekend day in half the weeks or fewer is not named, one in more than half is', () => {
    const at = (end: string) => weekdayRunDaysByRouteDir({
      calendar: [cal('fri', '00001'), weekend('sun', '0', '1', '20261214', end)], calendarDates: [], trips: [trip('9', 'fri'), trip('9', 'sun')],
    } as never, '20261214').get('9::0')?.weekendDays;
    expect(at('20270110')).toBeUndefined();
    expect(at('20270117')).toEqual(['Sunday']);
  });
  it('a weekend-only or Mon–Fri route still gets no label', () => {
    const days = weekdayRunDaysByRouteDir({
      calendar: [cal('wk', '11111'), weekend('we', '1', '1')], calendarDates: [], trips: [trip('W', 'we'), trip('D', 'wk'), trip('D', 'we')],
    } as never, '20261214');
    expect(days.size).toBe(0);
  });
});

// CIV-6368: the label must read the feed's own calendar, not the one rider week the pipeline narrows gtfs to (the first
// dry run published no label anywhere because it read that week).
describe('a Friday-only route through the whole pipeline (CIV-6368)', () => {
  it('names Friday', async () => {
    const { default: JSZip } = await import('jszip');
    const { processGtfsBuffer } = await import('../process-core');
    const zip = new JSZip();
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/New_York\n');
    zip.file('routes.txt', 'route_id,route_short_name,route_long_name,route_type\nF,2,Friday,3\nD,1,Daily,3\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\nA,Alpha,40.00,-75.90\nB,Beta,40.05,-75.85\n');
    zip.file('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nsh,40.00,-75.90,1\nsh,40.05,-75.85,2\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nfri,0,0,0,0,1,0,0,20260101,20301231\nwk,1,1,1,1,1,0,0,20260101,20301231\n');
    const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'];
    const times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
    for (const [route, svc] of [['F', 'fri'], ['D', 'wk']]) for (let h = 7; h <= 18; h++) {
      const id = `${route}${h}`;
      trips.push(`${route},${svc},${id},Beta,0,sh`);
      times.push(`${id},${String(h).padStart(2, '0')}:00:00,${String(h).padStart(2, '0')}:00:00,A,1`, `${id},${String(h).padStart(2, '0')}:20:00,${String(h).padStart(2, '0')}:20:00,B,2`);
    }
    zip.file('trips.txt', trips.join('\n') + '\n');
    zip.file('stop_times.txt', times.join('\n') + '\n');
    const result = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'test' });
    const rows = JSON.parse(result.geojson).features.map((f: any) => f.properties).filter((p: any) => p.stopId == null && p.day === 'Weekday');
    expect(rows.find((p: any) => p.routeId === 'F')?.weekdayDays).toEqual(['Friday']);
    expect(rows.find((p: any) => p.routeId === 'D')?.weekdayDays).toBeUndefined();
  });
});
