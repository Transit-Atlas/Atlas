import { describe, expect, it } from 'vitest';
import { lostLines, type ArtifactSummary } from '../releaseDiff.js';
import { lastServiceByRoute } from '../seasonalPause.js';
import type { GtfsCalendar } from '../../types/gtfs.js';

// CIV-4398 (Ryan's pick 1, 2026-12-07): "Let the gate pass a line that ends on its own date, or a seasonal line, and list each
// one on the gate's report." A line missing from the new feed is seasonal when the live artifact shows its own service
// ended before its live feed did (UTA 667, the Lagoon summer shuttle, at a next-day handover: live to 20261205, new from
// 20261206). Without that date (older artifacts) it stays held, as CIV-4307 holds any next-day handover.
const summary = (lines: string[], extra: Partial<ArtifactSummary> = {}): ArtifactSummary => ({
  counts: { stops: 1000, stopPoints: 1000, routes: lines.length, lines: lines.length },
  modes: ['Bus'], contentHash: lines.join(), routeSignatures: lines.map(l => `${l}|0,0|1,1`),
  lineRouteIds: Object.fromEntries(lines.map(l => [l, [`r${l}`]])),
  weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
  ...extra,
});
const filler = Array.from({ length: 30 }, (_, i) => `F${i + 1}`);
const uta = { start: '20261206', end: '20270410', liveFeedExpiry: '20261205' };

describe('seasonal lost lines (CIV-4398)', () => {
  it('passes UTA 667: its live service ended 20260928, before the live feed ended 20261205', () => {
    const live = summary([...filler, '667'], { routeLastDates: { r667: '20260928', rF1: '20261205' } });
    expect(lostLines(live, summary(filler), uta)).toEqual([
      { line: '667', text: '667 seasonal: its service ended 20260928, before the live feed ended 20261205', pass: 'seasonal' },
    ]);
  });

  it('holds a line whose live service ran to the end of the live feed (a next-day handover)', () => {
    const live = summary([...filler, '667'], { routeLastDates: { r667: '20261205' } });
    expect(lostLines(live, summary(filler), uta)[0].pass).toBeUndefined();
  });

  it('holds a line when the live artifact has no last service dates (made before CIV-4398)', () => {
    expect(lostLines(summary([...filler, '667']), summary(filler), uta)[0]).toEqual({ line: '667', text: '667 not in the feed' });
  });

  it('holds a line when the live feed end is unknown', () => {
    const live = summary([...filler, '667'], { routeLastDates: { r667: '20260928' } });
    expect(lostLines(live, summary(filler), { start: uta.start, end: uta.end })[0].pass).toBeUndefined();
  });
});

describe('lastServiceByRoute (CIV-4398)', () => {
  const cal = (service_id: string, start_date: string, end_date: string, days = '1'): GtfsCalendar => ({
    service_id, start_date, end_date, monday: days, tuesday: days, wednesday: days, thursday: days, friday: days, saturday: '0', sunday: '0',
  });

  it("gives each route its services' last running day, after removals and additions", () => {
    const out = lastServiceByRoute({
      // S ends Friday 20261218 but its last two weekdays are removed; X runs only on an added Saturday.
      calendar: [cal('S', '20261201', '20261218'), cal('W', '20261201', '20270226'), cal('X', '20261201', '20261202', '0')],
      calendarDates: [
        { service_id: 'S', date: '20261218', exception_type: '2' }, { service_id: 'S', date: '20261217', exception_type: '2' },
        { service_id: 'X', date: '20261219', exception_type: '1' },
      ] as never,
      trips: [{ route_id: 'shuttle', service_id: 'S' }, { route_id: 'main', service_id: 'S' }, { route_id: 'main', service_id: 'W' }, { route_id: 'event', service_id: 'X' }],
    });
    expect(out).toEqual({ shuttle: '20261216', main: '20270226', event: '20261219' });
  });

  it('leaves out a route whose services never run', () => {
    expect(lastServiceByRoute({ calendar: [cal('Z', '20261201', '20261231', '0')], calendarDates: [], trips: [{ route_id: 'z', service_id: 'Z' }] })).toEqual({});
  });
});
