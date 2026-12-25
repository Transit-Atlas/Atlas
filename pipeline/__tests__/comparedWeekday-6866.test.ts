import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DayName } from '../../shared/rules/days';
import { countOnComparedWeekday, type CountedWeek } from '../comparedWeekday';
import { compareFeedSides, comparisonMarkdown, readFeedSide } from '../feedCompare';
import { pairedStudioFile, studioBeforeAfterFile } from '../../shared/studioBeforeAfter';

// CIV-6866: the schedule comparison counted Wednesday's trips only, so a route that runs part of the week (YRT 360, Fridays) read 0.

const week = (leftOut: DayName[] = []): CountedWeek => ({ counted: 'Wednesday', leftOut });
const ran = (tripsByWeekday: Partial<Record<DayName, number>>) => ({ trips: tripsByWeekday.Wednesday ?? 0, tripsByWeekday });
const all = (n: number) => ran({ Monday: n, Tuesday: n, Wednesday: n, Thursday: n, Friday: n });
const count = (b: ReturnType<typeof ran> | null, a: ReturnType<typeof ran> | null, holidays: { before?: DayName[]; after?: DayName[] } = {}) =>
  countOnComparedWeekday(b, a, { before: week(holidays.before), after: week(holidays.after) });

describe('the weekday a comparison counts (Strategy, 2026-12-25)', () => {
  it('Wednesday, with nothing said, where both weeks run the same days', () => {
    expect(count(all(20), all(30))).toEqual({ before: all(20), after: all(30) });
  });
  it('one shared day: both sides are counted on it', () => {
    const { before, after } = count(ran({ Friday: 30 }), all(20));
    expect(before).toMatchObject({ trips: 30, countedOn: 'Friday', runsOn: ['Friday'] });
    expect(after).toMatchObject({ trips: 20, countedOn: 'Friday', runsOn: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] });
  });
  it('the same part-week days on both sides: the day is named and no days are listed', () => {
    const { before, after } = count(ran({ Friday: 30 }), ran({ Friday: 24 }));
    expect([before!.trips, before!.countedOn, before!.runsOn]).toEqual([30, 'Friday', undefined]);
    expect([after!.trips, after!.countedOn, after!.runsOn]).toEqual([24, 'Friday', undefined]);
  });
  it('no shared day: each on its own', () => {
    const { before, after } = count(ran({ Friday: 30 }), ran({ Monday: 8, Tuesday: 8, Wednesday: 8, Thursday: 8 }));
    expect([before!.trips, before!.countedOn]).toEqual([30, 'Friday']);
    expect([after!.trips, after!.countedOn]).toEqual([8, 'Monday']);
  });
  it('a holiday Monday in one week is no change of days', () => {
    const noMonday = ran({ Tuesday: 20, Wednesday: 20, Thursday: 20, Friday: 20 });
    expect(count(noMonday, all(20), { before: ['Monday'] })).toEqual({ before: noMonday, after: all(20) });
    expect(count(noMonday, all(20)).before!.runsOn).toEqual(['Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  });
  it('never a holiday where an ordinary day is shared, the usual Wednesday included', () => {
    const { before, after } = count(all(20), ran({ Wednesday: 6, Thursday: 20 }), { after: ['Wednesday'] });
    expect([before!.countedOn, before!.trips, after!.countedOn, after!.trips]).toEqual(['Thursday', 20, 'Thursday', 20]);
    const same = count(all(20), ran({ Monday: 20, Tuesday: 20, Wednesday: 6, Thursday: 20, Friday: 20 }), { after: ['Wednesday'] });
    expect([same.before!.trips, same.after!.trips, same.after!.runsOn]).toEqual([20, 20, undefined]);
    expect(same.after!.countedOn).not.toBe('Wednesday');
  });
  it("one week's holiday is still named among the other week's days", () => {
    const { before, after } = count(all(20), ran({ Friday: 20 }), { after: ['Monday'] });
    expect([before!.runsOn!.length, after!.runsOn]).toEqual([5, ['Friday']]);
  });
  it('a route in one week only is counted on a day it runs, and a full-week one is left alone', () => {
    expect(count(ran({ Friday: 30 }), null)).toEqual({ before: { trips: 30, tripsByWeekday: { Friday: 30 }, countedOn: 'Friday', runsOn: ['Friday'] }, after: null });
    expect(count(null, all(20))).toEqual({ before: null, after: all(20) });
  });
});

const DAYS: DayName[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
type Spec = { id: string; days: DayName[]; trips: number };
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

async function feed(routes: Spec[], removed: string[] = []): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.test,America/Toronto\n');
  zip.file('routes.txt', ['route_id,route_short_name,route_long_name,route_type', ...routes.map(r => `${r.id},${r.id},Route ${r.id},3`)].join('\n') + '\n');
  const stops = ['stop_id,stop_name,stop_lat,stop_lon'], shapes = ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence'];
  const trips = ['route_id,service_id,trip_id,trip_headsign,direction_id,shape_id'], times = ['trip_id,arrival_time,departure_time,stop_id,stop_sequence'];
  const calendar = ['service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date'];
  routes.forEach((r, i) => {
    calendar.push(`s${r.id},${DAYS.map(d => (r.days.includes(d) ? 1 : 0)).join(',')},20260801,20261231`);
    for (let s = 1; s <= 4; s++) {
      stops.push(`${r.id}${s},${r.id} stop ${s},${44.2 + i * 0.02},${-76.5 + s * 0.01}`);
      shapes.push(`sh${r.id},${44.2 + i * 0.02},${-76.5 + s * 0.01},${s}`);
    }
    for (let n = 0; n < r.trips; n++) {
      trips.push(`${r.id},s${r.id},${r.id}-${n},${r.id} end,0,sh${r.id}`);
      for (let s = 1; s <= 4; s++) times.push(`${r.id}-${n},${clock(540 + n * 30 + s * 5)},${clock(540 + n * 30 + s * 5)},${r.id}${s},${s}`);
    }
  });
  if (removed.length) zip.file('calendar_dates.txt', ['service_id,date,exception_type', ...removed.map(x => `${x},2`)].join('\n') + '\n');
  for (const [name, rows] of Object.entries({ stops, shapes, calendar, trips, stop_times: times })) zip.file(`${name}.txt`, rows.join('\n') + '\n');
  return zip.generateAsync({ type: 'nodebuffer' });
}

const WEEK = DAYS.slice(0, 5);
const compare = async (before: Buffer, after: Buffer, dates: [string, string] = ['20260916', '20261021']) => {
  const b = await readFeedSide(before, dates[0], { slug: 'test', region: 'Ontario' }), a = await readFeedSide(after, dates[1], { slug: 'test', region: 'Ontario' });
  const cmp = compareFeedSides('test', { ...b, file: 'b.zip' }, { ...a, file: 'a.zip' });
  return { cmp, file: studioBeforeAfterFile(cmp) };
};

describe('two schedules, read and compared', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-21T08:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });
  const full: Spec = { id: 'A', days: WEEK, trips: 20 };

  it('YRT 360: Fridays in the older week and none in the newer keeps its trips and its day', async () => {
    const { file } = await compare(await feed([full, { id: '360', days: ['Friday'], trips: 15 }]), await feed([full]));
    const change = file.changes.find(c => c.route === '360')!;
    expect(change.before).toMatchObject({ trips: 15, countedOn: 'Friday', runsOn: ['Friday'] });
    expect(change.after).toBeNull();
    expect(file.unchanged).toEqual(['A']);
  });

  it('one shared day is compared on it', async () => {
    const { cmp, file } = await compare(await feed([full, { id: 'F', days: ['Friday'], trips: 15 }]), await feed([full, { id: 'F', days: WEEK, trips: 10 }]));
    const change = file.changes.find(c => c.route === 'F')!;
    expect([change.before!.trips, change.before!.countedOn, change.after!.trips, change.after!.countedOn]).toEqual([15, 'Friday', 10, 'Friday']);
    expect(cmp.changed.find(c => c.route === 'F')!.days.Weekday!.what).toContain('trips');
  });

  it('no shared day is never compared', async () => {
    const { cmp, file } = await compare(await feed([full, { id: 'F', days: ['Friday'], trips: 15 }]), await feed([full, { id: 'F', days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], trips: 10 }]));
    expect(cmp.changed.map(c => c.route)).toEqual([]);
    const { before, after } = cmp.otherWeekdays.find(c => c.route === 'F')!.days.Weekday!;
    expect([before!.trips, before!.countedOn, after!.trips, after!.countedOn]).toEqual([15, 'Friday', 10, 'Monday']);
    expect(comparisonMarkdown(cmp)).not.toMatch(/15 on Friday/);
    expect(file.changes).toEqual([]);
    // Studio's page doesn't count it among the routes that didn't change.
    expect(pairedStudioFile(file).unchanged).toEqual(['A']);
  });

  it('other days with the same figures stay unchanged on the page and are kept for the MCP', async () => {
    const { file } = await compare(await feed([full, { id: 'D', days: WEEK, trips: 12 }]), await feed([full, { id: 'D', days: WEEK.slice(0, 4), trips: 12 }]));
    expect(file.changes.map(c => c.route)).toEqual([]);
    expect(file.unchanged).toEqual(['A', 'D']);
    expect(file.otherWeekdays!.map(c => [c.route, c.after!.runsOn!.length, c.after!.countedOn])).toEqual([['D', 4, 'Wednesday']]);
  });

  it('a holiday Monday (Thanksgiving, October 12, 2026) is no change of days', async () => {
    const same = [full, { id: 'D', days: WEEK, trips: 12 }];
    const { file } = await compare(await feed(same), await feed(same, ['sA,20261012', 'sD,20261012']), ['20260916', '20261014']);
    expect(file.changes).toEqual([]);
    expect(file.otherWeekdays).toBeUndefined();
  });
});
