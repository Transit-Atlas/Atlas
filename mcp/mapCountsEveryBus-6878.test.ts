/**
 * CIV-6878 (Atlas-Internal#2083): Calgary 3, weekday 3-7 PM, is every 8 on the map beside every 10 and every 11 on the card. The map
 * counts every bus on the stretch the trips share; the lines leave out the short trips signed for another place. The answer says so.
 */
import { describe, expect, it } from 'vitest';
import { cardLeavesOutStretchBuses } from './atlasData/cardLines';
import { MCP_ANSWER_NOTES } from './answerNotes';

/** One direction's main row: `all` buses on the stretch every `stretch` minutes, `own` of them the row's, every `every`. */
const row = (directionId: number, headsign: string, { all, own, stretch, every }: { all: number; own: number; stretch: number; every: number }) => {
  const hours = (n: number) => ({ 15: Math.ceil(n / 4), 16: Math.ceil(n / 4), 17: Math.floor(n / 4), 18: n - 2 * Math.ceil(n / 4) - Math.floor(n / 4) });
  const spread = (typical: number, buses: number) => ({ pmPeak: { low: typical - 2, typical, high: typical + 3, buses } });
  return {
    agencySlug: 'calgary', routeId: '3', routeShortName: '3', day: 'Weekday', directionId, headsign, stretchRole: 'main', departuresInDay: own, departuresByHour: hours(own),
    headwayByPeriod: { pmPeak: every }, headwayByPeriodSustained: { pmPeak: true }, periodGapSpread: spread(every, own), departureSpan: { first: 900, last: 1130 },
    stretchRoutePeriodHeadway: { pmPeak: stretch }, stopOwnDepartures: { ref: { pmPeak: own } }, stopOwnPeriodHeadways: { ref: { pmPeak: every } },
    stretchMeta: { main: { stops: 60, refStop: 'ref', trips: all, period: { pmPeak: stretch }, departuresByHour: hours(all), rows: { cadence: { pmPeak: stretch }, longestGap: { pmPeak: stretch + 3 }, consistent: ['pmPeak'], gapSpread: spread(stretch, all) } }, tails: [] },
  };
};
const leavesOut = (rows: unknown[], wait: number | null) => cardLeavesOutStretchBuses({ rows } as never, 'pmPeak', wait);

describe('a map figure faster than every card line, because the lines leave out buses on the shared stretch (CIV-6878)', () => {
  it('Calgary 3 weekday 3-7 PM: every 8 beside every 10 and every 11', () => {
    expect(leavesOut([row(0, 'Centre St N', { all: 28, own: 25, stretch: 8, every: 10 }), row(1, 'Elbow Drive', { all: 24, own: 22, stretch: 8, every: 11 })], 8)).toBe(true);
    expect(MCP_ANSWER_NOTES.mapCountsEveryBus(8)).toBe('Atlas colours and filters this route by every 8 min, counting every bus on the stretch its trips share. The card\'s lines count only the buses going to the place they name, so they read less often. Give both, and say what each one counts.');
  });
  it('not a near miss: 60 on the map beside 61, where the row runs every bus on the stretch', () => {
    expect(leavesOut([row(0, 'North', { all: 4, own: 4, stretch: 61, every: 61 }), row(1, 'South', { all: 4, own: 4, stretch: 61, every: 61 })], 60)).toBe(false);
  });
  it('not where only one direction leaves buses out, no line is slower, or there is no wait', () => {
    const north = row(0, 'Centre St N', { all: 28, own: 25, stretch: 8, every: 10 });
    expect(leavesOut([north, row(1, 'Elbow Drive', { all: 24, own: 24, stretch: 9, every: 9 })], 8)).toBe(false);
    expect(leavesOut([north], 10)).toBe(false);
    expect(leavesOut([north], null)).toBe(false);
  });
});
