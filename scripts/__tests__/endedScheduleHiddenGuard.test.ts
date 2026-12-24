import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { endedScheduleHidden, longEndedSlugs, scheduleEndedLong, slugsWithFigures } from '../../shared/feedAvailability';
import { ENDED_SCHEDULE_HIDE_DAYS } from '../../shared/rules/limits';
import { addDaysYmd } from '../../shared/ymdDates';
import { scheduleEndsSoon } from '../../mcp/toolHelpers';
import { routeCardFeedDates } from '../../shared/routeCardRoute';

// CIV-4443 (Ryan picked 1: "Stop showing figures once a schedule has been over 90 days ended"): the map, the cards and the
// MCP all use one predicate (endedScheduleHidden), so a long-ended agency shows no figures on all three.
const now = new Date('2026-12-07T18:00:00Z');
const TODAY = '20261207';
const iso = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
const agency = (slug: string, lastFeedExpiry: string) => ({ slug, timezone: 'America/Chicago', lastFeedExpiry });
const FIGURES = { routes: [{ every: 15 }] };

/** What each of the three surfaces says about an agency whose schedule ended on `end`: does it keep its figures? */
function surfaces(end: string) {
  const a = agency('x', end);
  const map = slugsWithFigures(new Set(['x']), [a], now).has('x');
  const mcp = !('figuresHidden' in (scheduleEndsSoon({ ...FIGURES, scheduleValidThrough: iso(end) }, iso(TODAY)) as object));
  const card = !scheduleEndedLong(a, now);
  return { map, mcp, card };
}

describe('long-ended schedules show no figures (CIV-4443)', () => {
  it('hides a two-year-ended agency (Evansville, ended 20250115) on the map, cards and MCP', () => {
    expect(surfaces('20250115')).toEqual({ map: false, mcp: false, card: false });
    const answer = scheduleEndsSoon({ ...FIGURES, agency: 'Evansville', scheduleValidThrough: '2025-01-15' }, iso(TODAY)) as Record<string, unknown>;
    expect(answer.routes).toBeUndefined();
    expect(answer.agency).toBe('Evansville');
    expect(String(answer.scheduleEnded)).toMatch(/ended on 2025-01-15/);
  });

  it('keeps figures for an agency ended 30 days ago, with the existing ended notice', () => {
    const end = addDaysYmd(TODAY, -30);
    expect(surfaces(end)).toEqual({ map: true, mcp: true, card: true });
    expect(routeCardFeedDates(agency('x', end))).toMatchObject({ routeIsStale: true });
    const answer = scheduleEndsSoon({ ...FIGURES, scheduleValidThrough: iso(end) }, iso(TODAY)) as { routes?: unknown; scheduleEnded?: string };
    expect(answer.routes).toBeDefined();
    expect(answer.scheduleEnded).toBeTruthy();
  });

  it('keeps figures at exactly 90 days and hides them at 91, the same on all three', () => {
    expect(ENDED_SCHEDULE_HIDE_DAYS).toBe(90);
    expect(surfaces(addDaysYmd(TODAY, -90))).toEqual({ map: true, mcp: true, card: true });
    expect(surfaces(addDaysYmd(TODAY, -91))).toEqual({ map: false, mcp: false, card: false });
    expect(endedScheduleHidden(addDaysYmd(TODAY, -91), TODAY)).toBe(true);
  });

  it('never hides an undated schedule', () => {
    expect(endedScheduleHidden(null, TODAY)).toBe(false);
    expect(scheduleEndedLong({ slug: 'x', lastFeedExpiry: null } as never, now)).toBe(false);
  });

  it('leaves the agency itself listed: only the drawn set shrinks', () => {
    const agencies = [agency('a', '20250115'), agency('b', addDaysYmd(TODAY, 200))];
    expect([...slugsWithFigures(new Set(['a', 'b']), agencies, now)]).toEqual(['b']);
    expect(agencies).toHaveLength(2);
  });

  it('compare rows for a long-ended agency lose their figures, the others keep theirs', () => {
    const r = scheduleEndsSoon({ agencies: [
      { agency: 'Old', routesMeeting: 4, scheduleValidThrough: '2025-01-15' },
      { agency: 'New', routesMeeting: 9, scheduleValidThrough: '2027-06-01' },
    ] }, iso(TODAY)) as { agencies: Array<Record<string, unknown>> };
    expect(r.agencies[0].routesMeeting).toBeUndefined();
    expect(r.agencies[0].figuresHidden).toBe(true);
    expect(r.agencies[1].routesMeeting).toBe(9);
  });

  it('every surface imports the one predicate, none retypes the 90', () => {
    const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
    expect(read('src/apps/Interval.tsx')).toContain('slugsWithFigures');
    expect(read('src/components/Interval/panels/RouteCardHeadway.tsx')).toContain('scheduleEndedLong');
    expect(read('src/pages/AgencyPage.tsx')).toContain('endedScheduleHidden');
    expect(read('mcp/toolHelpers.ts')).toContain('endedScheduleHidden');
    expect(read('mcp/listAgenciesSteps.ts')).toContain('endedLongIso');
    expect(read('shared/feedAvailability.ts')).toContain('ENDED_SCHEDULE_HIDE_DAYS');
  });

  it('the night and focus overlays, the Live card and list_agencies use the same predicate', () => {
    const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
    const interval = read('src/apps/Interval.tsx');
    expect(interval).toContain('longEndedSlugs');
    expect(interval).toMatch(/layers: overlayLayers/);
    expect(interval).toContain('focusAgencySlugs: drawnFocusSlugs');
    expect(read('src/apps/live/liveVehicles/useLiveRouteSchedule.ts')).toContain('scheduleEndedLong');
    expect(read('src/apps/live/liveVehicles/useSelectedRouteNotes.ts')).toContain('scheduleEndedLong');
    expect(read('src/pages/AgencyPage.tsx')).toMatch(/noMidday = !figuresHidden/);
    expect(read('mcp/listAgenciesSteps.ts')).toContain('endedSchedules');
    // The overlays' set is the one slugsWithFigures subtracts.
    const agencies = [agency('old', '20250115'), agency('new', addDaysYmd(TODAY, 100))];
    expect([...longEndedSlugs(agencies, now)]).toEqual(['old']);
  });
});
