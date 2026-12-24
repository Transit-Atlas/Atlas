import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { commentBody, earlyTrips, feedEndResult, hasWeekdayTrips, lastPosted, notices, oldTimetable, runCheck, sharedDates, stopOffByKm, tripProblems, type Problem, type Result } from '../feeds/feed-problem-watch';

// CIV-3267: post the first week a reported problem reads fixed, and once if it breaks again; never repeat.
const problems: Problem[] = [
  { id: 'a-expired', title: 'A feed expired', linear: ['CIV-1'], check: { type: 'feed-end-date', slug: 'a' } },
  { id: 'b-blocked', title: 'B blocks downloads', linear: ['CIV-2'], check: { type: 'url-zip', url: 'https://example.org/b.zip' } },
];

describe('feed problem watch (CIV-3267)', () => {
  it('posts a newly fixed problem once, with its marker', () => {
    const results: Result[] = [{ id: 'a-expired', status: 'fixed', detail: 'the feed now runs to 20270601' }, { id: 'b-blocked', status: 'broken', detail: 'HTTP 403' }];
    const first = notices(results, lastPosted([]));
    expect(first.map(n => [n.id, n.change])).toEqual([['a-expired', 'fixed']]);
    const body = commentBody(first, problems, '2026-11-30');
    expect(body).toContain('<!-- feed-watch:a-expired:fixed -->');
    expect(body).toContain('CIV-1');
    expect(notices(results, lastPosted([body]))).toEqual([]);
  });
  it('posts once when a fixed problem breaks again, and stays quiet on errors', () => {
    const posted = lastPosted(['<!-- feed-watch:a-expired:fixed -->']);
    expect(notices([{ id: 'a-expired', status: 'broken', detail: 'the feed still ends 20261114' }], posted).map(n => n.change)).toEqual(['broke again']);
    expect(notices([{ id: 'a-expired', status: 'error', detail: 'timeout' }], posted)).toEqual([]);
    expect(notices([{ id: 'b-blocked', status: 'broken', detail: 'HTTP 403' }], posted)).toEqual([]);
  });
  it('every listed problem has a known check, an agency that exists, and its Linear item', () => {
    const list = JSON.parse(readFileSync(resolve(__dirname, '../../shared/data/reported-problems.json'), 'utf8')) as { problems: Problem[] };
    const ids = new Set<string>();
    for (const p of list.problems) {
      expect(ids.has(p.id)).toBe(false); ids.add(p.id);
      expect(p.linear.length).toBeGreaterThan(0);
      expect(['feed-end-date', 'url-zip', 'rt-direction', 'early-trips', 'trip-flags', 'stop-location', 'new-timetable', 'one-timetable', 'manual']).toContain(p.check.type);
      const slug = (p.check as { slug?: string }).slug;
      if (slug) expect(() => readFileSync(resolve(__dirname, `../../config/agencies/${slug}.json`))).not.toThrow();
    }
  });
  it('fixed problems are retired, and MATA stays so the watch catches its next lapse (CIV-5668)', () => {
    const ids = (JSON.parse(readFileSync(resolve(__dirname, '../../shared/data/reported-problems.json'), 'utf8')) as { problems: Problem[] }).problems.map(p => p.id);
    for (const id of ['evansville-blocked', 'lowell-expired', 'cheyenne-expired', 'tor-expired', 'appalcart-expired', 'guadalajara-doubled-stops',
      'srta-expired', 'tart-expired', 'ecat-expired', 'path-expired', 'lawa-flyaway-gone', 'lax-flyaway-truncated-zip', 'via-boulder-doubled-timetables']) expect(ids).not.toContain(id);
    expect(ids).toContain('mata-expired');
  });
  // CIV-6857 (Atlas-Internal#2061): the watch posted these three as fixed on December 15 and 21, 2026; none was.
  describe('never calls an unrenewed feed fixed (CIV-6857)', () => {
    it("Simi Valley's and Carson Circuit's own end dates have passed, though their calendars run for years", () => {
      const simi = feedEndResult({ feedInfoEnd: '20230601', feedExpiry: '20301231', calendarOnlyEnd: '20301231' }, '20261221');
      expect(simi).toEqual({ status: 'broken', detail: "the feed's own end date is still 20230601" });
      expect(feedEndResult({ feedInfoEnd: '20261126', feedExpiry: '20320103', calendarOnlyEnd: '20320103' }, '20261221').status).toBe('broken');
      expect(feedEndResult({ feedInfoEnd: null, feedExpiry: '20991231', calendarOnlyEnd: '20991231' }, '20261221').status).toBe('broken');
    });
    it('a feed whose own end date is still to come is fixed, by feed_info or by its calendar', () => {
      expect(feedEndResult({ feedInfoEnd: '20270313', feedExpiry: '20320103', calendarOnlyEnd: '20320103' }, '20261221')).toEqual({ status: 'fixed', detail: 'the feed now runs to 20270313' });
      expect(feedEndResult({ feedInfoEnd: '20261126', feedExpiry: '20270409', calendarOnlyEnd: '20270409' }, '20261221').status).toBe('fixed');
      expect(feedEndResult({ feedInfoEnd: '20261126', feedExpiry: '20261130', calendarOnlyEnd: '20261130' }, '20261221').status).toBe('broken');
    });
    it('a weekday calendar with no trips is not weekday service (Moose Jaw: Saturday trips only)', () => {
      const cal = (service_id: string, weekday: string, saturday: string) => ({ service_id, monday: weekday, tuesday: weekday, wednesday: weekday, thursday: weekday, friday: weekday, saturday, sunday: '0', start_date: '20261201', end_date: '20280408' });
      const calendar = [cal('2432', '1', '0'), cal('sat', '0', '1')];
      const trip = (service_id: string) => ({ route_id: 'r', service_id, trip_id: `t-${service_id}` });
      // Saturday service on Christmas Day, a Friday, doesn't make weekday service.
      const calendarDates = [{ service_id: 'sat', date: '20261225', exception_type: '1' }];
      const feed = (trips: unknown[]) => ({ trips, calendar, calendarDates }) as Parameters<typeof hasWeekdayTrips>[0];
      expect(hasWeekdayTrips(feed([trip('sat')]), '20261221')).toBe(false);
      expect(hasWeekdayTrips(feed([trip('sat'), trip('2432')]), '20261221')).toBe(true);
      const moose = (JSON.parse(readFileSync(resolve(__dirname, '../../shared/data/reported-problems.json'), 'utf8')) as { problems: Problem[] }).problems.find(p => p.id === 'moose-jaw-expired');
      expect(moose?.check).toEqual({ type: 'feed-end-date', slug: 'moose-jaw', weekdayTrips: true });
    });
  });
  describe('a newer timetable (CIV-6309)', () => {
    const days = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
    const feed = (services: Array<[route: string, start: string, end: string]>) => ({
      trips: services.map(([route_id], i) => ({ route_id, service_id: `s${i}`, trip_id: `t${i}` })),
      calendar: services.map(([, start_date, end_date], i) => ({ service_id: `s${i}`, ...days, start_date, end_date })), calendarDates: [],
    }) as Parameters<typeof oldTimetable>[0];
    it("the old file coming back isn't a fix, though it runs past today (Springfield, Missouri)", () => {
      expect(oldTimetable(feed([['02', '20261004', '20270102']]), { startsFrom: '20261211' })).toContain('starts 20261004');
      expect(oldTimetable(feed([['02', '20261004', '20261210'], ['02', '20261211', '20270102']]), { startsFrom: '20261211' })).toBeNull();
    });
    it('one route that already runs past the date is not a fix; every listed route has to (Athens, Ohio)', () => {
      const want = { runsPast: '20261231', routes: ['7492', '7833'] };
      expect(oldTimetable(feed([['7492', '20240101', '20261231'], ['7833', '20240101', '20261231'], ['7832', '20250101', '20271231']]), want)).toContain('2 routes have no trips after 20261231');
      expect(oldTimetable(feed([['7492', '20270101', '20271231']]), want)).toContain('7833');
      expect(oldTimetable(feed([['7492', '20270101', '20271231'], ['7833', '20270101', '20271231']]), want)).toBeNull();
    });
  });
  it("finds a route's trips that start before a time (CIV-3279: Siskiyou's 2:42 AM trip)", async () => {
    const zip = new JSZip();
    zip.file('routes.txt', 'route_id,route_short_name\n10986,5\n10985,1\n');
    zip.file('trips.txt', 'route_id,service_id,trip_id\n10986,wk,early\n10986,wk,day\n10985,wk,other\n');
    zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nearly,02:42:00,02:42:00,a,1\nearly,03:19:00,03:19:00,b,2\nday,10:55:00,10:55:00,a,1\nother,4:30:00,4:30:00,a,1\n');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect(await earlyTrips(buf, '5', '05:00:00')).toEqual(['early 02:42:00']);
    expect(await earlyTrips(buf, '1', '05:00:00')).toEqual(['other 4:30:00']);
    expect(await earlyTrips(buf, '5', '02:00:00')).toEqual([]);
  });
  it("finds the coming dates two timetables share (CIV-6325: The COMET's weekdays on December 28 to 30)", async () => {
    const zip = new JSZip();
    const week = '1,1,1,1,1,0,0,20261221,20270108';
    zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n651,${week}\n653,${week}\n648,0,0,0,0,0,1,0,20261221,20270108\n`);
    const off = (id: string, dates: string[]) => dates.map(d => `${id},${d},2`).join('\n');
    zip.file('calendar_dates.txt', `service_id,date,exception_type\n${off('651', ['20261221', '20261222', '20261223', '20261224', '20261225', '20261231', '20270101', '20270104', '20270105', '20270106', '20270107', '20270108'])}\n`);
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect(await sharedDates(buf, ['651', '653'], '20261217')).toEqual(['20261228', '20261229', '20261230']);
    expect(await sharedDates(buf, ['651', '653'], '20261230')).toEqual(['20261230']);
    expect(await sharedDates(buf, ['648', '653'], '20261217')).toEqual([]);
    expect(await sharedDates(buf, ['901', '902'], '20261217')).toEqual([]);
  });
  it('reads quoted commas and doubled quotes in the feed files (CIV-5850)', async () => {
    const zip = new JSZip();
    zip.file('routes.txt', '"route_id",route_short_name,route_long_name\n"r,1","5","Five, Main"\nr2,1,One\n');
    zip.file('trips.txt', 'trip_headsign,route_id,service_id,trip_id\n"East, ""N"" x","r,1",wk,"early,1"\n"West, y",r2,wk,other\n"North, z","r,1",wk,"t""1"\n');
    zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"early,1",02:42:00,02:42:00,a,1\n"early,1",03:19:00,03:19:00,b,2\n"t""1",03:00:00,03:00:00,a,1\nother,4:30:00,4:30:00,a,1\n');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect(await earlyTrips(buf, '5', '05:00:00')).toEqual(['early,1 02:42:00', 't"1 03:00:00']);
    expect(await earlyTrips(buf, '1', '05:00:00')).toEqual(['other 4:30:00']);
  });
  it('reads the CIV-3532 trip errors by route: backwards times, a doubled stop_sequence, a stop at 0,0, a too-fast leg (CIV-3569)', () => {
    const trips = [{ route_id: 'r1', service_id: 'wk', trip_id: 'flip' }, { route_id: 'r2', service_id: 'wk', trip_id: 'ok' }, { route_id: 'r3', service_id: 'wk', trip_id: 'fast' }];
    const stops = [{ stop_id: 'a', stop_name: 'A', stop_lat: '39.3933', stop_lon: '-82.1204' }, { stop_id: 'b', stop_name: 'B', stop_lat: '39.3572', stop_lon: '-82.1037' }, { stop_id: 'z', stop_name: 'buffer (not a stop)', stop_lat: '0', stop_lon: '0' }];
    const st = (trip_id: string, t: string, stop_id: string, seq: number) => ({ trip_id, arrival_time: t, departure_time: t, stop_id, stop_sequence: String(seq) });
    const gtfs = {
      trips, stops, routes: [],
      stopTimes: [st('flip', '23:12:00', 'a', 1), st('flip', '11:15:00', 'b', 2), st('ok', '07:33:00', 'a', 1), st('ok', '07:34:00', 'b', 2), st('ok', '07:40:00', 'b', 2), st('ok', '07:50:00', 'z', 3), st('fast', '07:33:00', 'a', 1), st('fast', '07:34:00', 'b', 2)],
    } as unknown as Parameters<typeof tripProblems>[0];
    expect(tripProblems(gtfs, 'times-backwards', ['r1'])).toHaveLength(1);
    expect(tripProblems(gtfs, 'times-backwards', ['r3'])).toEqual([]);
    expect(tripProblems(gtfs, 'duplicate-sequence')).toEqual(['trip ok lists stop_sequence 2 twice']);
    expect(tripProblems(gtfs, 'stop-at-zero', ['r2'])).toEqual(['stop z at 0,0 is on trip ok']);
    expect(tripProblems(gtfs, 'stop-at-zero', ['r1'])).toEqual([]);
    // 4.3 km in one minute sits under the review flag's 130 km/h once a rounding minute is allowed; the watch's plain cap catches it.
    expect(tripProblems(gtfs, 'speed-too-fast', ['r3'])).toEqual([]);
    expect(tripProblems(gtfs, 'speed-too-fast', ['r3'], 110)).toHaveLength(1);
  });
  it('a manual entry is listed every run and never posts (CIV-3715)', async () => {
    const p: Problem = { id: 'm', title: 'M', linear: ['CIV-3715'], check: { type: 'manual', note: 'check the printed timetable' } };
    const r = await runCheck(p, '20261201');
    expect(r).toEqual({ id: 'm', status: 'manual', detail: 'check the printed timetable' });
    expect(notices([r], lastPosted(['<!-- feed-watch:m:fixed -->']))).toEqual([]);
  });
  it('measures how far a stop sits from where it should (CIV-3715: Brownsville TL-822, longitude sign flipped)', () => {
    const near: [number, number] = [25.912015, -97.492988];
    const flipped = [{ stop_id: 'TL-822', stop_lat: '25.9120150000', stop_lon: '97.4929880000' }];
    expect(stopOffByKm(flipped, 'TL-822', near)!).toBeGreaterThan(10_000);
    expect(stopOffByKm([{ stop_id: 'TL-822', stop_lat: '25.9120150000', stop_lon: '-97.4929880000' }], 'TL-822', near)).toBeLessThan(0.01);
    expect(stopOffByKm(flipped, 'TL-999', near)).toBeNull();
  });
});
