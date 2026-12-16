// CIV-6050 (Ryan, 2026-12-15: "Show what's running that week"): the map reads the week that is running, History the usual one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapAnchor, pickRiderWeek } from '../serviceDays.js';
import { ordinaryServiceByLine } from '../ordinaryService.js';
import { weekServicesText } from '../serviceWeekKey.js';
import { decideRefreshSkipUnchanged } from '../refreshMeta.js';
import { processConfigKey } from '../agencyFeeds.js';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
const cal = (service_id: string, start_date: string, end_date: string, on = '1111100') =>
  ({ service_id, start_date, end_date, ...Object.fromEntries(DAYS.map((d, i) => [d, on[i]])) }) as never;
const off = (service_id: string, ...dates: string[]) => dates.map(date => ({ service_id, date, exception_type: '2' }) as never);
const add = (service_id: string, ...dates: string[]) => dates.map(date => ({ service_id, date, exception_type: '1' }) as never);
const trips = (route_id: string, service_id: string, n: number) => Array.from({ length: n }, (_, i) => ({ route_id, service_id, trip_id: `${route_id}-${service_id}-${i}` }));

// A network with a school route: off from December 21 to January 1, holiday service on the 25th and 1st.
const calendar = [cal('wk', '20261101', '20270430'), cal('school', '20261101', '20270430'), cal('sat', '20261101', '20270430', '0000010'), cal('sun', '20261101', '20270430', '0000001')];
const closed = ['20261221', '20261222', '20261223', '20261224', '20261225', '20261228', '20261229', '20261230', '20261231', '20270101'];
const calendarDates = [...off('wk', '20261225', '20270101'), ...add('sun', '20261225', '20270101'), ...off('school', ...closed)];
const all = [...trips('1', 'wk', 40), ...trips('444', 'school', 6), ...trips('1', 'sat', 20), ...trips('1', 'sun', 10)];
const routes = [{ route_id: '1', route_short_name: '1' }, { route_id: '444', route_short_name: '444' }];
const read = (anchor: string, extra: Record<string, unknown> = {}) =>
  pickRiderWeek({ calendar, calendarDates, trips: all, routes, anchor, runningWeek: true, region: 'Ontario', ...extra } as never);

describe('the running week', () => {
  it('reads the anchor\'s own week, with the holiday left out of the weekday', () => {
    const { week, unusual } = read('20261221');
    expect(week.dates).toMatchObject({ Monday: '20261221', Thursday: '20261224', Friday: null, Saturday: '20261226', Sunday: '20261227' });
    expect(week.services.Wednesday).toEqual(['wk']);
    expect(unusual).toBe('holiday');
  });
  it('is the ordinary week before and after, and never one that has not started', () => {
    for (const [anchor, monday] of [['20261216', '20261214'], ['20270104', '20270104']]) {
      const { week, unusual } = read(anchor);
      expect(week.dates.Monday).toBe(monday);
      expect(week.services.Monday).toEqual(['school', 'wk']);
      expect(unusual).toBeNull();
    }
  });
  it('a holiday the agency runs as any other day stays in', () => {
    const { week } = read('20261221', { calendarDates: [] });
    expect(week.dates.Friday).toBe('20261225');
  });
  it('a holiday that runs only as Christmas Eve\'s short day does is still left out', () => {
    const { week } = read('20261221', { calendarDates: [...calendarDates, ...off('wk', '20261224'), ...add('sun', '20261224')] });
    expect(week.dates).toMatchObject({ Thursday: '20261224', Friday: null });
  });
  it('a school break with no holiday is told apart, so History saves nothing from it', () => {
    const { week, unusual } = read('20261216', { calendarDates: off('school', '20261214', '20261215', '20261216', '20261217', '20261218') });
    expect(week.services.Wednesday).toEqual(['wk']);
    expect(unusual).toBe('break');
  });
  it('off, the usual week is read as before', () => {
    const { week, unusual } = read('20261221', { runningWeek: false });
    expect(week.services.Wednesday).toEqual(['school', 'wk']);
    expect(unusual).toBeNull();
  });
});

describe('the day a refresh reads its week from', () => {
  afterEach(() => vi.unstubAllEnvs());
  const week = (runAt: string) => { vi.stubEnv('ATLAS_RUN_AT', runAt); return read(mapAnchor(true)).week.dates.Saturday; };
  it('is the run\'s own day in Toronto, however late on Monday it starts', () => {
    expect(week('2026-12-21T06:00:00Z')).toBe('20261226');
    expect(week('2026-12-22T04:30:00Z')).toBe('20261226');
  });
  it('never a week that has not started: a Sunday run reads the week ending that day', () => {
    expect(week('2026-12-20T23:00:00Z')).toBe('20261219');
    expect(week('2026-12-21T04:59:00Z')).toBe('20261219');
  });
});

describe('what a holiday week makes the refresh process', () => {
  const text = (anchor: string, extra = {}) => weekServicesText(read(anchor, extra).week);
  const noSchool = { calendarDates: off('wk', '20261225', '20270101') };
  it('nothing, where the other weekdays run as usual', () => {
    expect(text('20261221', noSchool)).toBe(text('20261216', noSchool));
  });
  it('the agency whose service changes', () => expect(text('20261221')).not.toBe(text('20261216')));
  it('the region and the running week are not settings: the week key carries them', () => {
    const agency = { slug: 'x' } as never;
    expect(processConfigKey({ ...(agency as object), region: 'Ontario' } as never)).toBe(processConfigKey(agency));
  });
  it('an agency History skipped is processed in the next ordinary week, though nothing else moved', () => {
    const same = { forceRefresh: false, hasSupplementals: false, feedExpired: false, peekedExpiry: '20270430', peekedVersion: null, serviceWeek: 'k', lastServiceWeek: 'k', contentKey: 'c', lastFeedContentKey: 'c' };
    expect(decideRefreshSkipUnchanged(same as never).skip).toBe(true);
    expect(decideRefreshSkipUnchanged({ ...same, historyDue: true } as never).skip).toBe(false);
  });
});

describe('ordinaryServiceByLine', () => {
  const service = (over: Record<string, unknown> = {}) => {
    const { week } = read('20261221', over);
    return ordinaryServiceByLine({ calendar, calendarDates, trips: all, routes, region: 'Ontario', weekDates: [...DAYS].map(d => week.dates[(d[0].toUpperCase() + d.slice(1)) as 'Monday']), ...over } as never);
  };
  it('gives this week, the ordinary weeks and the date a line is back', () => {
    expect(service()).toEqual({ '1': { now: [40, 20, 10], ordinary: [40, 20, 10] }, '444': { now: [0, 0, 0], ordinary: [6, 0, 0], back: '20270104' } });
  });
  it('a file that ends before an ordinary week shows no ordinary service', () => {
    const short = calendar.map((c: Record<string, string>) => ({ ...c, end_date: '20270103' }));
    expect(service({ calendar: short })['1']).toEqual({ now: [40, 20, 10], ordinary: [0, 0, 0] });
  });
  it('a file that ends on the Saturday of its one ordinary week still shows its Sunday service', () => {
    const ends = [cal('wk', '20261101', '20270108'), cal('school', '20261101', '20270108'), cal('sat', '20261101', '20270109', '0000010'), cal('sun', '20261101', '20270103', '0000001')];
    expect(service({ calendar: ends })['1'].ordinary).toEqual([40, 20, 10]);
    // Its last week read as the running one: the Sunday it lacks is not filled in from the week before.
    expect(service({ calendar: ends, weekDates: ['20270104', '20270105', '20270106', '20270107', '20270108', '20270109', '20270110'] })['1'].ordinary).toEqual([40, 20, 0]);
  });
  it('a summer line counts from its first ordinary week', () => {
    const summer = [...calendar, cal('summer', '20270601', '20270831')];
    expect(service({ calendar: summer, trips: [...all, ...trips('99', 'summer', 12)], routes: [...routes, { route_id: '99', route_short_name: '99' }] })['99']).toEqual({ now: [0, 0, 0], ordinary: [12, 0, 0], back: '20270601' });
  });
});
