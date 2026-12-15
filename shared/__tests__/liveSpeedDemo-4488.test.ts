/**
 * CIV-4488 (Ryan, 2026-12-08, picked 1): "For the Spokane demo on Ryan's Mac only, Speed shows a Spokane stretch once it has
 * 4 recorded weekdays instead of 7. The other minimums (400 m, 30 trips in total, 10 trips in that part of the day) stay.
 * Every Spokane figure says how many weekdays it rests on ("based on 4 weekdays"). Everywhere else the minimum stays 7.
 * This ends when Spokane has 7 recorded weekdays, about Dec 15."
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SPEED_DEMO_MIN_WEEKDAYS, SPEED_MINIMUMS, speedMinWeekdays } from '../rules/live';
import { speedNetworkFile, summarizeSpeed, type SpeedFile, type SpeedTraversal } from '../liveSpeed';
import { SPEED_NOT_MEASURED_TEXT, rankRouteStretches } from '../liveSpeedRank';
import { STUDIO_LIVE_PENDING } from '../liveWording';

afterEach(() => { vi.resetModules(); });

/** The shared lists as a process running in `where` builds them (they are built at import). */
async function asRunning(where: 'public' | 'mac') {
  vi.resetModules();
  const shows = await import('../agencyShows');
  shows.setShowsWhere(where);
  return { shows, access: await import('../liveAccess') };
}

const demoSlugs = Object.keys(SPEED_DEMO_MIN_WEEKDAYS);
const upTo = (n: number) => Array.from({ length: n + 1 }, (_, i) => i);

describe('Speed demo minimum (CIV-4488)', () => {
  it('only Spokane has one, below the usual minimum', () => {
    expect(demoSlugs).toEqual(['spokane']);
    for (const s of demoSlugs) expect(SPEED_DEMO_MIN_WEEKDAYS[s]).toBeLessThan(SPEED_MINIMUMS.weekdays);
  });

  // CIV-5877 (Ryan, 2026-12-15: "The MCP is ok for scheduled data just not live"; Atlas-Internal DECISIONS 2026-12-15): a
  // demo agency's schedules may be on the hosted MCP; its Live speeds and every other Live reading stay Mac-only.
  it('every demo agency\'s Live stays Mac-only: never on the public site\'s Live, the public Live reader or the hosted MCP\'s Live', async () => {
    const { shows, access } = await asRunning('public');
    for (const s of demoSlugs) {
      expect(access.MAC_ONLY_ANALYSIS_SLUGS).toContain(s);
      expect(access.LIVE_ARCHIVE_SLUGS).not.toContain(s);
      expect(access.RECORDING_SLUGS).not.toContain(s);
      expect(access.liveCloudServes(s)).toBe(false);
      expect(shows.agencyShows(s, 'liveAnalysis', 'public')).toBe(false);
      expect(shows.agencyShows(s, 'liveMap', 'public')).toBe(false);
    }
  });

  it('every other agency keeps the usual minimum, however few weekdays it has', async () => {
    const { access } = await asRunning('mac');
    const others = [...new Set([...access.RECORDER_SLUGS, ...access.LIVE_ARCHIVE_SLUGS])].filter(s => !demoSlugs.includes(s));
    expect(others.length).toBeGreaterThan(0);
    for (const s of others) for (const n of upTo(SPEED_MINIMUMS.weekdays + 3)) expect(speedMinWeekdays(s, n)).toBe(SPEED_MINIMUMS.weekdays);
  });

  it('Spokane uses 4 until it has the usual number of recorded weekdays, then the usual minimum on its own', () => {
    for (const n of upTo(SPEED_MINIMUMS.weekdays - 1)) expect(speedMinWeekdays('spokane', n)).toBe(SPEED_DEMO_MIN_WEEKDAYS.spokane);
    for (const n of [SPEED_MINIMUMS.weekdays, SPEED_MINIMUMS.weekdays + 4]) expect(speedMinWeekdays('spokane', n)).toBe(SPEED_MINIMUMS.weekdays);
  });

  describe('figures', () => {
    const stretch = { fromStopId: 'a', toStopId: 'b', directionId: 0, metres: 1000 };
    const key = '0|a|b';
    const hourOf = (t: number) => Math.floor(t / 3600) % 24;
    const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}`; // 2026-11-16 is a Monday
    const trips = (days: number[], perDay: number): SpeedTraversal[] =>
      days.flatMap(d => Array.from({ length: perDay }, (_, i) => ({ key, departT: 7 * 3600 + i * 60, sec: 300, date: day(d) })));
    const four = [16, 17, 18, 19].slice(0, SPEED_DEMO_MIN_WEEKDAYS.spokane);
    const perDay = Math.ceil(SPEED_MINIMUMS.trips / four.length);
    const min = SPEED_DEMO_MIN_WEEKDAYS.spokane;

    it('4 weekdays show a figure under the demo minimum, and none under the usual one', () => {
      expect(summarizeSpeed([stretch], trips(four, perDay), hourOf, null, min)[0]).toMatchObject({ weekdays: min, kmh: { amPeak: 12 } });
      expect(summarizeSpeed([stretch], trips(four, perDay), hourOf, null)[0].notMeasured).toBe('weekdays');
    });

    it('the other minimums stay', () => {
      expect(summarizeSpeed([stretch], trips(four, 1), hourOf, null, min)[0].notMeasured).toBe('trips');
      expect(summarizeSpeed([{ ...stretch, metres: SPEED_MINIMUMS.stretchM - 1 }], trips(four, perDay), hourOf, null, min)[0].notMeasured).toBe('length');
    });

    it('the reason and every figure say the demo numbers', () => {
      // The stretch sits between two others, so it is not at a line end (those are left out of the ranking, CIV-4234).
      const chain = [{ ...stretch, fromStopId: 'x', toStopId: 'a' }, stretch, { ...stretch, fromStopId: 'b', toStopId: 'y' }];
      const three = summarizeSpeed(chain, trips(four.slice(0, min - 1), perDay + 5), hourOf, null, min);
      const ranked = rankRouteStretches(three.map(s => ({ ...s, fromName: 'A', toName: 'B' })), null, min);
      expect(ranked.notMeasured).toHaveLength(1);
      expect(ranked.notMeasured[0].reason).toBe(`recorded on fewer than ${min} weekdays`);
      expect(rankRouteStretches(three, null).notMeasured[0].reason).toBe(SPEED_NOT_MEASURED_TEXT.weekdays);
      expect(STUDIO_LIVE_PENDING.speedBasedOnWeekdays(4)).toBe('based on 4 weekdays');
    });

    it('the network file carries the demo minimum only when a route used one', () => {
      const file = (minWeekdays?: number): SpeedFile => ({
        schema: 1, agency: 'x', route: 'r', generatedAt: '', timeZone: 'UTC', dates: [], directionLabels: {},
        stretches: summarizeSpeed([stretch], trips(four, perDay), hourOf, null, min).map(s => ({ ...s, fromName: 'A', toName: 'B', coordinates: [] })),
        ...(minWeekdays != null ? { minWeekdays } : {}),
      });
      expect(speedNetworkFile('spokane', [file(min)]).minWeekdays).toBe(min);
      expect(speedNetworkFile('ttc', [file()])).not.toHaveProperty('minWeekdays');
    });
  });
});
