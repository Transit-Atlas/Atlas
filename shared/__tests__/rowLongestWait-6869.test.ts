import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { readCardAtMapStop } from '../routeCardMapStop';
import { routeCardRowValue } from '../routeCardRowValue';
import { longestWaitAtLastStop, rowLongestWait } from '../rowLongestWait';

// CIV-6869: TTC 123 to Kipling via East Mall, weekday 6-9 AM: its own 13 buses come every 14 min (longest 15), on a stretch where
// three branches together come every 6 (longest 8). The line said "every 14 min" with a longest wait of 8.
const spread = (low: number, typical: number, high: number, buses: number) => ({ amPeak: { low, typical, high, buses } });
const stretch = { stops: 12, refStop: 'dundas', trips: 33, departuresByHour: { 6: 11, 7: 11, 8: 11 }, rows: { cadence: { amPeak: 6 }, longestGap: { amPeak: 8 }, consistent: ['amPeak'], gapSpread: spread(4, 6, 8, 33) } };
const row = (own: ReturnType<typeof spread> | undefined, count = 13) => readCardAtMapStop({
  stretchRole: 'main', headwayByPeriod: { amPeak: 14 }, maxGapByPeriod: { amPeak: 15 }, headwayByPeriodSustained: { amPeak: true }, departuresByHour: { 6: 5, 7: 4, 8: 4 },
  stopOwnDepartures: { dundas: { amPeak: count } }, stopOwnPeriodHeadways: { dundas: { amPeak: 14 } }, ...(own ? { periodGapSpread: own } : {}),
  stretchMeta: { main: stretch, tails: [] },
} as unknown as ShapeProperties);
const shown = (d: ShapeProperties) => routeCardRowValue(d, { period: 'amPeak', hoveredHour: null, stretchMode: true, noRegularService: false, maxHeadway: Infinity });

describe('a card row gives the longest wait of the buses its figure is read from (CIV-6869)', () => {
  it('its own, where the row shows its own buses, never the shared stretch\'s', () => {
    const d = row(spread(11, 14, 15, 13)), v = shown(d);
    expect(v).toMatchObject({ shownHeadway: 14, ownBuses: true });
    expect(rowLongestWait(d, 'amPeak', v)).toBe(15);
  });
  it('the stretch\'s, where the row shows the stretch\'s figure', () => {
    const d = row(spread(4, 6, 9, 33), 33), v = shown(d);
    expect(v.ownBuses).toBeUndefined();
    expect(rowLongestWait(d, 'amPeak', v)).toBe(8);
  });
  it('is never shorter than the figure shown: none is given instead', () => {
    expect(rowLongestWait(row(spread(5, 9, 12, 13)), 'amPeak', { shownHeadway: 14, ownBuses: true, rowNoRegular: false })).toBeNull();
    expect(rowLongestWait(row(undefined), 'amPeak', { shownHeadway: 14, rowNoRegular: false })).toBeNull();
    for (const every of [6, 8, 9, 14, 15, 16]) {
      for (const ownBuses of [true, undefined] as const) {
        const longest = rowLongestWait(row(spread(11, 14, 15, 13)), 'amPeak', { shownHeadway: every, ownBuses, rowNoRegular: false });
        if (longest != null) expect(longest).toBeGreaterThanOrEqual(every);
      }
    }
  });
});

describe('a line that reads Irregular gives the longest wait between its own trips, or none (CIV-6884)', () => {
  const irregular = { shownHeadway: undefined, rowNoRegular: true, edgeText: undefined, headwayLabel: undefined };
  it('none with no spread of its own, never the stretch\'s (TTC 25A weekday midday: 10 min, the 25B\'s buses)', () => {
    const d = row(undefined, 0);
    expect(d.periodGapSpread?.amPeak?.high).toBe(8);
    expect(rowLongestWait(d, 'amPeak', irregular)).toBeNull();
  });
  it('the gap between its two trips', () => {
    expect(rowLongestWait(row(spread(95, 95, 95, 2), 2), 'amPeak', irregular)).toBe(95);
  });
  it('the stretch\'s, where every bus on it is the line\'s own and the line publishes no spread (STL 903 weekday AM peak: 2 of 2)', () => {
    expect(rowLongestWait(row(undefined, 33), 'amPeak', irregular)).toBe(8);
    expect(rowLongestWait(row(undefined, 32), 'amPeak', irregular)).toBeNull();
  });
  it('says when the wait is the one at the line\'s last stop (Ride On 5 to Twinbrook, Sunday 3-7 PM: 82 there, 40 where it is read)', () => {
    const d = { stretchRowPeriods: ['amPeak'], ownPeriodGapSpread: spread(38, 40, 82, 5), periodGapSpread: spread(40, 40, 40, 6) } as unknown as ShapeProperties, v = { shownHeadway: 40 };
    expect(longestWaitAtLastStop(82, d, 'amPeak', v)).toBe(true);
    expect(longestWaitAtLastStop(40, d, 'amPeak', v)).toBe(false);
    expect(longestWaitAtLastStop(82, d, 'amPeak', { ...v, edgeText: 'every 40 min, with one 82 min gap' })).toBe(false);
    expect(longestWaitAtLastStop(82, { ...d, periodGapSpread: d.ownPeriodGapSpread }, 'amPeak', v)).toBe(false);
    expect(longestWaitAtLastStop(82, { ...d, stretchRowPeriods: undefined }, 'amPeak', v)).toBe(false);
  });
  it('none new on a line named by where it starts, whose count can hold another start\'s buses (SEAT 4 from Railroad Ave, weekday 6-9 AM: 60 beside a real 120)', () => {
    const d = { stretchRowPeriods: ['amPeak'], ownPeriodGapSpread: spread(60, 60, 60, 2) } as unknown as ShapeProperties, trips = { rowNoRegular: true, headwayLabel: 'every 60 min', tripCount: 2 };
    expect(rowLongestWait(d, 'amPeak', trips, 'to Norwich')).toBe(60);
    expect(rowLongestWait(d, 'amPeak', trips, 'from Railroad Ave')).toBeNull();
    // Behind a route's own number too (Portland's 9B, Metro Transit's 38G).
    expect(rowLongestWait(d, 'amPeak', trips, '9B · from West Falmouth Hannaford to Congress & Maine Med')).toBeNull();
    // One it gave already keeps its wait.
    expect(rowLongestWait(d, 'amPeak', { rowNoRegular: true }, 'from Railroad Ave')).toBe(60);
    // So does one that shows a number (NJ Transit 27 from Franklin St, Sunday 3-7 PM: 15 buses counted from three starts), unless it gave a wait already.
    expect(rowLongestWait(d, 'amPeak', { shownHeadway: 60 }, 'from Railroad Ave')).toBeNull();
    expect(rowLongestWait({ ...d, periodGapSpread: spread(60, 60, 60, 2) } as unknown as ShapeProperties, 'amPeak', { shownHeadway: 60 }, 'from Railroad Ave')).toBe(60);
  });
  it('is never shorter than the wait after an early bus the words name (NJ Transit 129, weekday 3-7 PM: 3:08, then from 5:48 PM)', () => {
    const d = { stretchRowPeriods: ['amPeak'], ownPeriodGapSpread: spread(20, 20, 156, 5) } as unknown as ShapeProperties;
    expect(rowLongestWait(d, 'amPeak', { shownHeadway: 20, edgeText: 'At 3:08 PM, then every 20 min from 5:48 PM' }, 'to Hackensack')).toBe(160);
    expect(rowLongestWait(d, 'amPeak', { shownHeadway: 20 }, 'to Hackensack')).toBe(156);
  });
  it('the spread it already has, where the row was never read at a stretch', () => {
    const d = readCardAtMapStop({ periodGapSpread: spread(20, 45, 70, 4) } as unknown as ShapeProperties);
    expect(d.stretchRowPeriods).toBeUndefined();
    expect(rowLongestWait(d, 'amPeak', irregular)).toBe(70);
  });
  it('its own longer one where the line says when its buses run, never the stretch\'s shorter one (CIV-7318)', () => {
    expect(rowLongestWait(row(spread(3, 14, 40, 13)), 'amPeak', { ...irregular, edgeText: 'every 30 min until 8 AM' })).toBe(40);
  });
});

describe('a longest wait is never shorter than a real one at the stop the line is read at (CIV-7318)', () => {
  // Waukesha 9 to Downtown Transit Center, weekday 3-7 PM: 3 of its 7 buses end at its last stop, 41 min apart at most; all 7 leave
  // Woodburn at Grandview, where the line is read, with 61 min between two of them.
  it('counts all of the line\'s buses where every bus there is its own', () => {
    const d = { stretchRole: 'main', stretchRowPeriods: [], stopOwnDepartures: { woodburn: { pmPeak: 7 } }, stretchMeta: { main: { refStop: 'woodburn' }, tails: [] },
      periodGapSpread: { pmPeak: { low: 30, typical: 35, high: 61, buses: 7 } }, ownPeriodGapSpread: { pmPeak: { low: 35, typical: 38, high: 41, buses: 3 } } } as unknown as ShapeProperties;
    const irregular = { shownHeadway: undefined, rowNoRegular: true };
    expect(rowLongestWait(d, 'pmPeak', irregular)).toBe(61);
    // One of the seven is another branch's, and its last stop misses three of its six: neither count can say.
    expect(rowLongestWait({ ...d, stopOwnDepartures: { woodburn: { pmPeak: 6 } } } as unknown as ShapeProperties, 'pmPeak', irregular)).toBeNull();
    // Another stop sees an eighth.
    expect(rowLongestWait({ ...d, stopOwnDepartures: { woodburn: { pmPeak: 7 }, main: { pmPeak: 8 } } } as unknown as ShapeProperties, 'pmPeak', irregular)).toBeNull();
  });
  // Strategy, 2026-12-25: a count one bus short is used by where the bus is. Halifax 8 to Sackville Terminal, weekday 6-9 AM: six buses leave its fullest
  // stop from 6:19 to 8:58; at the stop the line is read at, the first of them leaves at 5:58 and its waits run to 38; at its last stop, to 40.
  const sixth = (near: object, stretchHigh: number, ownHigh: number, buses = 5) => ({ stretchRole: 'main', stretchRowPeriods: ['amPeak'], stretchMeta: { main: { refStop: 'read' }, tails: [] },
    stopOwnDepartures: { full: { overnight: 2, amPeak: 6, midday: 11 }, read: { amPeak: buses, ...near } },
    periodGapSpread: { amPeak: { low: 30, typical: 32, high: stretchHigh, buses } }, ownPeriodGapSpread: { amPeak: { low: 30, typical: 30, high: ownHigh, buses } } } as unknown as ShapeProperties);
  const half = { shownHeadway: 32, rowNoRegular: false };
  it('gives the longer of the two counts where the bus missing left just before or after these hours', () => {
    expect(rowLongestWait(sixth({ overnight: 3, midday: 11 }, 38, 40), 'amPeak', half)).toBe(40);
    expect(rowLongestWait(sixth({ overnight: 2, midday: 12 }, 41, 40), 'amPeak', half)).toBe(41);
  });
  it('keeps the wait two counts one bus short agree on, wherever the bus is (KCATA 47: 45 min in both)', () => {
    expect(rowLongestWait(sixth({ overnight: 2, midday: 11 }, 45, 45), 'amPeak', half)).toBe(45);
  });
  it('gives none where the bus is missing from the middle, or two are missing', () => {
    expect(rowLongestWait(sixth({ overnight: 2, midday: 11 }, 38, 40), 'amPeak', half)).toBeNull();
    expect(rowLongestWait(sixth({ overnight: 4, midday: 11 }, 38, 38, 4), 'amPeak', half)).toBeNull();
  });
  it('gives the line\'s own longer wait beside a stretch other branches share, and the stop\'s where they don\'t', () => {
    const d = (count: number) => row(spread(11, 14, 27, 13), count);
    expect(rowLongestWait(d(13), 'amPeak', { shownHeadway: 6, rowNoRegular: false })).toBe(27);
    expect(rowLongestWait(d(33), 'amPeak', { shownHeadway: 6, rowNoRegular: false })).toBe(8);
  });
  // The line's own list can miss buses too (its last stop, where some don't go): a count is used only where it holds all of them.
  it('gives a count that has all of the line\'s own buses, and none where neither does, never another branch\'s shorter one', () => {
    const value = { shownHeadway: 6, rowNoRegular: false };
    expect(rowLongestWait(row(spread(11, 14, 90, 5), 13), 'amPeak', value)).toBeNull();
    expect(rowLongestWait(row(spread(11, 14, 90, 13), 13), 'amPeak', value)).toBe(90);
  });
  it('gives the figure where the line\'s own longest is a minute under it, and none where it is further under (MBTA 238: every 89, longest 88)', () => {
    const own = row(spread(80, 88, 88, 2), 2);
    expect(rowLongestWait(own, 'amPeak', { shownHeadway: 89, ownBuses: true, rowNoRegular: false })).toBe(89);
    expect(rowLongestWait(own, 'amPeak', { shownHeadway: 90, ownBuses: true, rowNoRegular: false })).toBeNull();
  });
  // MTD Champaign 1 to Lot E-14, weekday midday: every 15 min, 10 to 20 apart; the stretch slot at its stop holds the 4 buses to Champaign Walmart.
  it('gives none from another destination\'s gaps, but keeps the longer wait it gave before where its own count is shorter (CIV-7254; Strategy, December 25)', () => {
    const d = { stretchRole: 'main', stretchRowPeriods: [], stopOwnDepartures: { e14: { midday: 24 } }, stretchMeta: { main: { refStop: 'e14' }, tails: [] },
      periodGapSpread: { midday: { low: 90, typical: 90, high: 90, buses: 4 } }, ownPeriodGapSpread: { midday: { low: 10, typical: 10, high: 20, buses: 24 } } } as unknown as ShapeProperties;
    expect(rowLongestWait(d, 'midday', { shownHeadway: 15, rowNoRegular: false })).toBe(90);
    expect(rowLongestWait({ ...d, ownPeriodGapSpread: undefined } as unknown as ShapeProperties, 'midday', { shownHeadway: 15, rowNoRegular: false })).toBeNull();
  });
});

describe('as many buses at the last stop as at the fullest isn\'t the same buses (CIV-7318)', () => {
  // Eugene 11, weekday 3-7 PM: 16 buses at its last stop up to 17 min apart, 15 of its own at the stop the figure is read at, one 30 min gap there.
  const eugene = (pool: ReturnType<typeof spread>, atStop: number) => ({ stretchRole: 'main', stretchRowPeriods: [], stopOwnDepartures: { mid: { amPeak: atStop }, busy: { amPeak: 16 } }, ownPeriodGapSpread: spread(10, 15, 17, 16), periodGapSpread: pool,
    stretchMeta: { main: { ...stretch, refStop: 'mid' }, tails: [] } }) as unknown as ShapeProperties;
  it('gives the longer of the two where every bus at the stop is the line\'s own', () => {
    expect(rowLongestWait(eugene(spread(10, 15, 30, 15), 15), 'amPeak', { shownHeadway: 15 })).toBe(30);
  });
  it('never a wait another branch\'s buses are counted in, but never one shorter than its own words name', () => {
    const other = eugene(spread(10, 11, 12, 15), 14);
    expect(rowLongestWait(other, 'amPeak', { shownHeadway: 15 })).toBe(17);
    expect(rowLongestWait(other, 'amPeak', { shownHeadway: 15, edgeText: 'every 15 min, with one 30 min gap' })).toBe(30);
    expect(rowLongestWait(other, 'amPeak', { shownHeadway: 15, edgeText: 'every 15 min until 8 AM, then every 60 min' })).toBe(60);
    expect(rowLongestWait(other, 'amPeak', { shownHeadway: 15, edgeText: 'every 15 min, with gaps of 48 and 62 min' })).toBe(62);
    // Guelph 10, weekday AM peak: 35 beside "every 38".
    expect(rowLongestWait(other, 'amPeak', { shownHeadway: 15, edgeText: 'every 38 min, then every 20 from 7:45 AM' })).toBe(38);
    // Commerce 200, Saturday 7-11 PM: the card shows "3 trips", and the range kept behind it runs to the edge of the hours.
    expect(rowLongestWait(other, 'amPeak', { shownHeadway: 15, headwayLabel: 'every 45–108 min' })).toBe(108);
    expect(rowLongestWait(other, 'amPeak', { rowNoRegular: true, headwayLabel: 'every 45–108 min', tripCount: 3 })).toBeLessThan(108);
  });
});
