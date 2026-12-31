// CIV-7604: the dry-run compare prints a stop card row's range only where the card shows it. It read the stored low end, so a row
// that lost a false range (UTA 750 to Ogden, weekday evening: "every 50–60" to "every 60") read as unchanged.
import { describe, expect, it } from 'vitest';
import { diffStopCards, loadStopCardCode, stopCardRows, type StopCardCode } from '../audit/stopCardDiffs.js';

const row = (headsign: string, i: number, own: number) => ({
  type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: [[0, 0], [1, 1]] },
  properties: {
    routeId: '750', routeShortName: '750', shortName: '750', directionId: 0, day: 'Weekday', headsign, stopOrder: ['S'], stretchRole: 'tail', stretchIndex: i, stretchCovers: ['main', i],
    headwayByPeriod: { evening: 60 }, headway: 60, stopHeadways: { S: 60 }, stopPeriodHeadways: { S: { evening: 60 } }, stopPeriodRangeLows: { S: { evening: 50 } },
    stopOwnDepartures: { S: { evening: own } }, stopOwnPeriodHeadways: { S: { evening: 60 } }, departuresByHour: { 19: 1, 20: 1, 21: 1, 22: 1 },
  },
});
const stop = { type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [0, 0] }, properties: { stopId: 'S', stopName: 'S', routeIds: ['750'] } };
const ogden = (code: StopCardCode, northTemple: number) =>
  stopCardRows(code, 'uta', [row('Ogden', 0, 4), row('North Temple', 1, northTemple), stop] as never, null).get('750|Weekday|evening|Ogden')?.get('S');

describe('a range on a compared stop card row', () => {
  it('is printed only where the card shows it', async () => {
    const code = await loadStopCardCode();
    expect(ogden(code, 4)).toEqual({ figure: 60, words: 'every 60 min', label: 'to Ogden' });
    expect(ogden(code, 0)).toEqual({ figure: 60, words: 'every 50–60 min', label: 'to Ogden' });
  });
  it('a row that loses its range is a change', async () => {
    const code = await loadStopCardCode();
    const key = '750|Weekday|evening|Ogden';
    const before = new Map([[key, new Map([['S', ogden(code, 0)!]])]]);
    const after = new Map([[key, new Map([['S', ogden(code, 4)!]])]]);
    expect(diffStopCards('uta', before, after).diffs).toMatchObject([{ kind: 'stop cards', base: 'every 50–60 min', change: 'every 60 min' }]);
  });
});
