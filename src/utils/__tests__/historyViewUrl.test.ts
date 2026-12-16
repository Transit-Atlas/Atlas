import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeHistoryView, historyDayPickerShown, historyDefaultPeriod, historyDefaultView, historyEffectiveView, parseHistoryView } from '../historyViewUrl';
import { agencyHasWeekendValues } from '../../../shared/historyYearMap';
import { DAY_PREF_KEY, openingDay, openingDaySource, saveDayPref } from '../openingDay';

const at = (hour: number) => new Date(2026, 9, 28, hour, 30);

describe('History view in the link (map params h, p)', () => {
  it('reads the map format: h minutes or all, p a period key', () => {
    expect(parseHistoryView('?h=15&p=amPeak', undefined, false)).toEqual({ maxHeadway: 15, period: 'amPeak', day: 'Weekday' });
    expect(parseHistoryView('?h=all&p=midday', undefined, false)).toEqual({ maxHeadway: Infinity, period: 'midday', day: 'Weekday' });
  });

  it('an older History link without p, or with the retired all-day p, opens on the default period (CIV-1097)', () => {
    expect(parseHistoryView('?agency=marta&hroute=6', at(12), false)).toEqual({ maxHeadway: Infinity, period: 'midday', day: 'Weekday' });
    expect(parseHistoryView('?h=all&p=all', at(8), false)).toEqual({ maxHeadway: Infinity, period: 'amPeak', day: 'Weekday' });
    expect(parseHistoryView('?h=-3&p=brunch', at(17), false)).toEqual({ maxHeadway: Infinity, period: 'pmPeak', day: 'Weekday' });
  });

  it('writes h and p always (picker off), so the map reads neither as its own default', () => {
    expect(encodeHistoryView({ maxHeadway: Infinity, period: 'midday', day: 'Weekday' }, false)).toEqual({ h: 'all', p: 'midday' });
    expect(encodeHistoryView({ maxHeadway: 60, period: 'pmPeak', day: 'Weekday' }, false)).toEqual({ h: '60', p: 'pmPeak' });
  });

  it('round-trips', () => {
    const view = { maxHeadway: 20, period: 'evening' as const, day: 'Weekday' as const };
    const { h, p } = encodeHistoryView(view, false);
    expect(parseHistoryView(`?h=${h}&p=${p}`, undefined, false)).toEqual(view);
  });
});

describe('the period History opens on (CIV-1097)', () => {
  it('is the current period, as on the map', () => {
    expect(historyDefaultPeriod(at(7))).toBe('amPeak');
    expect(historyDefaultPeriod(at(13))).toBe('midday');
    expect(historyDefaultPeriod(at(16))).toBe('pmPeak');
    expect(historyDefaultPeriod(at(20))).toBe('evening');
  });

  it('is Late or Overnight at night too, with no special rule', () => {
    expect(historyDefaultPeriod(at(23))).toBe('late');
    expect(historyDefaultPeriod(at(1))).toBe('late');
    expect(historyDefaultPeriod(at(4))).toBe('overnight');
  });

  it('starts Frequency at All', () => {
    expect(historyDefaultView(at(13), false)).toEqual({ period: 'midday', maxHeadway: Infinity, day: 'Weekday' });
  });
});

describe("History's day in the link (CIV-1425)", () => {
  it('with the day picker on, round-trips hday and always writes it, like the map writes day (CIV-1433)', () => {
    const sat = { maxHeadway: 15, period: 'midday' as const, day: 'Saturday' as const };
    const encoded = encodeHistoryView(sat, true);
    expect(encoded).toEqual({ h: '15', p: 'midday', hday: 'Saturday' });
    expect(parseHistoryView(`?h=15&p=midday&hday=${encoded.hday}`, undefined, true)).toEqual(sat);
    expect(encodeHistoryView({ ...sat, day: 'Weekday' }, true)).toEqual({ h: '15', p: 'midday', hday: 'Weekday' });
    expect(parseHistoryView('?h=15&p=midday&hday=Weekday', undefined, true).day).toBe('Weekday');
  });

  it('with the day picker off, ignores hday and writes only h and p', () => {
    expect(parseHistoryView('?h=15&p=midday&hday=Sunday', undefined, false).day).toBe('Weekday');
    expect(encodeHistoryView({ maxHeadway: 15, period: 'midday', day: 'Sunday' }, false)).toEqual({ h: '15', p: 'midday' });
    expect(historyDefaultView(at(13), false).day).toBe('Weekday');
  });
});

describe('the day History opens on (CIV-1433: the map\'s own logic, openingDay)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 14, 12)); // a Saturday
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a link's hday wins", () => {
    store.set(DAY_PREF_KEY, 'Sunday');
    expect(parseHistoryView('?h=15&p=midday&hday=Weekday', undefined, true).day).toBe('Weekday');
  });

  it("without hday, the viewer's saved day (the map's own), never the map's day param", () => {
    store.set(DAY_PREF_KEY, 'Sunday');
    expect(parseHistoryView('?h=15&p=midday&day=Weekday', undefined, true).day).toBe('Sunday');
    expect(historyDefaultView(undefined, true).day).toBe('Sunday');
  });

  it("with no link day and nothing saved, today's day type, as on the map", () => {
    expect(parseHistoryView('?h=15&p=midday', undefined, true).day).toBe('Saturday');
    expect(parseHistoryView('?h=15&p=midday&hday=Funday', undefined, true).day).toBe('Saturday');
    expect(historyDefaultView(undefined, true).day).toBe('Saturday');
    expect(openingDay(undefined)).toBe('Saturday');
  });

  it("#2168: before 6 AM opens on the previous day's service, as Live and the MCP read now (serviceDayOf)", () => {
    vi.setSystemTime(new Date(2026, 10, 14, 1)); // 1 AM Saturday: Friday night's Late
    expect(openingDay(undefined)).toBe('Weekday');
    expect(historyDefaultView(undefined, true).day).toBe('Weekday');
    vi.setSystemTime(new Date(2026, 10, 15, 5, 59)); // 5:59 AM Sunday: Saturday's service
    expect(openingDay(null)).toBe('Saturday');
    vi.setSystemTime(new Date(2026, 10, 16, 0, 30)); // 12:30 AM Monday: Sunday's service
    expect(openingDay(null)).toBe('Sunday');
    vi.setSystemTime(new Date(2026, 10, 15, 6)); // 6 AM Sunday: Sunday
    expect(openingDay(null)).toBe('Sunday');
    vi.setSystemTime(new Date(2026, 10, 18, 2)); // 2 AM Wednesday: still a weekday
    expect(openingDay(null)).toBe('Weekday');
  });

  it('openingDaySource names where the opening day came from, so only the free fallback follows the Now clock', () => {
    expect(openingDaySource('Weekday')).toBe('link');
    expect(openingDaySource(undefined)).toBe('clock');
    expect(openingDaySource(null)).toBe('clock');
    store.set(DAY_PREF_KEY, 'Sunday');
    expect(openingDaySource(undefined)).toBe('saved');
    expect(openingDaySource('Weekday')).toBe('link');
  });

  it('a day the map saved by itself on an earlier visit is not a pick: today wins (CIV-6204)', () => {
    store.set('atlas_pref_day', 'Sunday');
    expect(openingDay(undefined)).toBe('Saturday');
    expect(openingDaySource(undefined)).toBe('clock');
  });

  it('saveDayPref stores the day the map reads', () => {
    saveDayPref('Sunday');
    expect(openingDay(null)).toBe('Sunday');
  });
});

describe('Day chip follows the open agency\'s weekend values (CIV-1646)', () => {
  const snap = (v2: Record<string, unknown>) => ({ label: '2026', year: 2026, weekdayHeadwayMin: 10, v2: { refDate: '20261110', key: 'k', rep: { h: 10 }, ...v2 } });
  const agency = (...snapshots: ReturnType<typeof snap>[]) => ({ routes: [{ snapshots }] }) as unknown as Parameters<typeof agencyHasWeekendValues>[0];

  it('data with weekend period values shows the chip; without (or only no-service days) hides it', () => {
    expect(agencyHasWeekendValues(agency(snap({ sat: { h: 20, p: { midday: 20 } } })))).toBe(true);
    expect(agencyHasWeekendValues(agency(snap({ sun: { h: 30, p: { evening: 30 } } })))).toBe(true);
    expect(agencyHasWeekendValues(agency(snap({ sat: { h: 20 }, sun: { none: true } })))).toBe(false);
    expect(agencyHasWeekendValues(agency(snap({})))).toBe(false);
    expect(agencyHasWeekendValues(agency())).toBe(false);
  });

  it('the picker shows with the flag unless the open agency has no weekend values', () => {
    expect(historyDayPickerShown(true, true)).toBe(true);
    expect(historyDayPickerShown(null, true)).toBe(true);
    expect(historyDayPickerShown(false, true)).toBe(false);
    expect(historyDayPickerShown(true, false)).toBe(false);
  });

  it('hides hday: the view stays Weekday and the link carries none, while the pick is kept for the next agency', () => {
    const view = { maxHeadway: Infinity, period: 'midday' as const, day: 'Saturday' as const };
    expect(historyEffectiveView(view, false).day).toBe('Weekday');
    expect(historyEffectiveView(view, true)).toBe(view);
    expect(encodeHistoryView(historyEffectiveView(view, false), false)).toEqual({ h: 'all', p: 'midday' });
    expect(parseHistoryView('?h=all&p=midday&hday=Saturday', undefined, false).day).toBe('Weekday');
  });
});
