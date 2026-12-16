import { describe, expect, it } from 'vitest';
import { liveNotRunningNow, liveScheduledHeadway, liveScheduledRows, liveScheduledRowsNow, noTripsInPeriodLine, notRunningLine } from '../../../shared/liveScheduledHeadway';
import { branchDisplayPeriodHeadway } from '../../../shared/routeFacts';
import { liveNotRunningText } from '../../../shared/noticeCopy';
import ttc96json from './fixtures/ttc-96-weekday.json';
import ttc29json from './fixtures/ttc-29-weekday.json';

// CIV-4165: the card's Combined row reads the main stretch (stretchMeta.main), no longer the branches' waits added up. This
// fixture predates stretchMeta, so each direction gets the main stretch value the card showed (every 6 one way, 9 the other).
const ttc96 = structuredClone(ttc96json) as unknown as GeoJSON.FeatureCollection;
for (const f of ttc96.features) {
  const p = f.properties as { directionId?: number; stretchMeta?: unknown };
  p.stretchMeta = { main: { stops: 40, refStop: 's', trips: 100, period: { midday: p.directionId === 1 ? 6 : 9 } }, tails: [] };
}
const ttc29 = ttc29json as unknown as GeoJSON.FeatureCollection;

// #1234: Live's "scheduled every N" is the route card's own number, not one pattern's.
describe('liveScheduledHeadway', () => {
  it('reads the card\'s Combined row where its branches are pooled (TTC 96 midday)', () => {
    // Each branch runs about every 17; together they run every 6 (one way) and every 9 (the other), as the card says.
    const own = ttc96.features
      .map(f => branchDisplayPeriodHeadway(f.properties as never, 'midday'))
      .filter((v): v is number => v != null);
    expect(Math.min(...own)).toBe(17);
    expect(liveScheduledHeadway(ttc96, 'ttc::96', 'Weekday', 'midday', 1)).toBe(6);
    expect(liveScheduledHeadway(ttc96, 'ttc::96', 'Weekday', 'midday', 0)).toBe(9);
  });

  it('with no direction picked, reads the more frequent direction', () => {
    expect(liveScheduledHeadway(ttc96, 'ttc::96', 'Weekday', 'midday', null)).toBe(6);
  });

  it('says nothing when the card shows no number (TTC 29 overnight)', () => {
    expect(liveScheduledHeadway(ttc29, 'ttc::29', 'Weekday', 'overnight', 1)).toBeNull();
  });

  it('says nothing for a route the layer does not have', () => {
    expect(liveScheduledHeadway(ttc29, 'ttc::999', 'Weekday', 'midday', null)).toBeNull();
  });
});

// CIV-5747 (Ryan, 2026-12-14: "why would we shown numbers in live when they dont run"): Live's scheduled figure is the
// route card's for the part of the day it is, so a rush-hour-only route has none at midday and one in the peak it runs.
// MiWay 108 (release-mxn9eixw, weekday): northbound in the AM peak, southbound in the PM peak, nothing at midday.
import miway108json from './fixtures/miway-108-weekday.json';
const miway108 = miway108json as unknown as GeoJSON.FeatureCollection;
describe('no scheduled figure in a part of the day a route does not run (CIV-5747)', () => {
  it('MiWay 108 has none at midday or late, and one in the AM peak', () => {
    expect(liveScheduledHeadway(miway108, 'miway::108', 'Weekday', 'midday', null)).toBeNull();
    expect(liveScheduledHeadway(miway108, 'miway::108', 'Weekday', 'late', null)).toBeNull();
    expect(liveScheduledHeadway(miway108, 'miway::108', 'Weekday', 'amPeak', null)).toEqual(expect.any(Number));
  });
});

// CIV-5765 (Ryan, 2026-12-14: "instead of justs aying its not running right now"): a part of the day with no trips gives
// the route card's own no-trips line and no Scheduled figure; one with some trips (MiWay 108 at weekday midday: some trips,
// no regular frequency) never reads as not running and keeps the card's own lines.
describe('not running right now (CIV-5765, CIV-5788)', () => {
  const at = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00-05:00`);
  const rowsAt = (hhmm: string) => [0, 1].flatMap(d => liveScheduledRowsNow(miway108, [], 'miway', '108', { directionId: d, label: '' }, at(hhmm)) ?? []);
  it('MiWay 108 at 10:30 AM has a trip under way: no line, the card\'s own Scheduled line', () => {
    expect(liveNotRunningNow(miway108, 'miway', '108', at('10:30'))).toBeNull();
    expect(rowsAt('10:30').map(r => r.value)).toEqual(['every 29 min until 10:48 AM']);
  });
  // CIV-5788: the clock, not the part of the day. Midday has trips (to 10:57 AM), but none is under way at noon.
  it('MiWay 108 at noon: not running right now, the next trip at 3:15 PM, no Scheduled line', () => {
    expect(liveNotRunningNow(miway108, 'miway', '108', at('12:00'))).toBe(liveNotRunningText('3:15 PM'));
    expect(rowsAt('12:00')).toEqual([]);
  });
  it('MiWay 108 at 3:30 PM runs again (its first afternoon trip boards at 3:15)', () => {
    expect(liveNotRunningNow(miway108, 'miway', '108', at('15:30'))).toBeNull();
    expect(rowsAt('15:30').map(r => r.headwayMin)).toEqual([32]);
  });
  it('MiWay 108 late at night: not running, no next trip that day, no Scheduled line', () => {
    expect(liveNotRunningNow(miway108, 'miway', '108', at('23:30'))).toBe(liveNotRunningText(null));
    expect(rowsAt('23:30')).toEqual([]);
  });
  // CIV-6247 (TTC 86 on 2026-12-16 at 5:34 AM: "Not running right now." above its own buses): before 6 AM the clock is still on the
  // day before, but the morning's first trips may be out, or be the next ones.
  it('before 6 AM the new day\'s first trips count: the next one is named, and once one is under way nothing says it isn\'t running', () => {
    const tuesday = (hhmm: string) => new Date(`2026-12-15T${hhmm}:00-05:00`);
    expect(liveNotRunningNow(miway108, 'miway', '108', tuesday('03:00'))).toBe(liveNotRunningText('5:12 AM'));
    expect(liveNotRunningNow(miway108, 'miway', '108', tuesday('05:13'))).toBeNull();
    // Monday: Sunday has no 108 at all, so only the morning's trips can say. A Sunday evening and a Saturday night still say nothing.
    expect(liveNotRunningNow(miway108, 'miway', '108', at('03:00'))).toBe(liveNotRunningText('5:12 AM'));
    expect(liveNotRunningNow(miway108, 'miway', '108', at('05:13'))).toBeNull();
    expect(liveNotRunningNow(miway108, 'miway', '108', new Date('2026-12-13T20:00:00-05:00'))).toBeNull();
    expect(liveNotRunningNow(miway108, 'miway', '108', new Date('2026-12-13T03:00:00-05:00'))).toBeNull();
    // The night's timetable alone says otherwise at 5:13: the fault itself.
    const rows = miway108.features.map(f => f.properties as object);
    expect(notRunningLine(rows, 'overnight', 24 * 60 + 5 * 60 + 13)).toBe(liveNotRunningText(null));
    expect(notRunningLine(rows, 'overnight', 24 * 60 + 5 * 60 + 13, rows)).toBeNull();
  });
  it('guard: no minute of the weekday gives a Scheduled line while the route is not running', () => {
    for (let m = 6 * 60; m < 24 * 60; m += 5) {
      const hhmm = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      if (liveNotRunningNow(miway108, 'miway', '108', at(hhmm))) expect(rowsAt(hhmm), hhmm).toEqual([]);
    }
  });
  it('guard: no part of the day with no trips gives a Scheduled figure', () => {
    const rows = miway108.features.map(f => f.properties as { departuresByHour?: Record<string, number> });
    const none = (['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight'] as const).filter(p => noTripsInPeriodLine(rows, p));
    // Overnight has its 5 AM trip (the next morning's first, counted in Overnight as the card counts it).
    expect(none).toEqual(['late']);
    for (const p of none) for (const d of [0, 1]) expect(liveScheduledRows(miway108, 'miway::108', 'Weekday', p, d).filter(r => r.headwayMin != null), p).toEqual([]);
  });
});
