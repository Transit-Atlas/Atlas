import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../stopRoutes';

// CIV-7566: a line's trips are read at one of the card's stops. Where another can have buses they leave out, the line keeps today's words.
type Counts = Record<string, number>;
const PER = 'pmPeak', plain = (words: string | undefined) => words?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
/** One line of a card of stops s and t, its buses at each, read at s: `marked` where they come unevenly there with no range to show. */
const line = (counts: Counts, { marked = false, wait = 90, more = [] as Counts[], later = 2 as number | readonly [number, number] | null } = {}) => {
  const [first, last] = typeof later === 'number' ? [later, later] : later ?? [0, 0];
  const feature = (at: Counts) => ({ type: 'Feature', geometry: { type: 'LineString' }, properties: {
    routeId: '77', routeShortName: '77', agencySlug: 'mdt', day: 'Weekday', directionId: 0, headsign: 'Downtown Miami', stretchRole: 'tail', stretchIndex: 0,
    stopOrder: ['s', 't', 'end'], stopHeadways: { s: wait, t: wait }, stopPeriodHeadways: { s: { [PER]: wait }, t: { [PER]: wait } }, headwayByPeriod: { [PER]: wait },
    stopOwnDepartures: Object.fromEntries(Object.entries(at).map(([id, n]) => [id, { [PER]: n }])), stopOwnPeriodHeadways: { s: { [PER]: wait }, t: { [PER]: wait } },
    stopPeriodEdges: { s: { [PER]: [15 * 60 + 17, 18 * 60 + 17, at.s] }, ...(later == null ? {} : { t: { [PER]: [15 * 60 + 17 + first, 18 * 60 + 17 + last, at.t] } }) }, departuresByHour: { 15: 1, 16: 1, 18: at.s - 2 },
    ...(marked ? { stopUneven: Object.fromEntries(['s', 't'].map(id => [id, { own: { [PER]: { low: 0, longest: 170 } } }])) } : {}),
  } });
  const features = [counts, ...more].map(feature);
  const [route] = buildStopRoutes({ siblingIdsByAgency: { mdt: new Set(['s', 't']) }, routesByAgency: { mdt: new Set(['77']) },
    layers: { mdt: { type: 'FeatureCollection', features } } as never, day: 'Weekday', period: PER });
  const [row] = route.branches;
  return { trips: row.uneven === 'no number' || row.numberAsTrips != null, words: plain(row.tripsText), left: Object.keys(row).filter(k => k === 'stopReads') };
};

const UNEVEN = { marked: true, wait: 30 };
describe('a line whose card stops can hold buses its trips leave out (CIV-7566)', () => {
  it('gives its trips where both stops have the same buses', () => {
    expect(line({ s: 3, t: 3 })).toMatchObject({ trips: true, words: '3 trips from 3–7 PM' });
    expect(line({ s: 5, t: 5 }, UNEVEN).trips).toBe(true);
  });
  it('keeps its wait where another stop has more of them, or fewer: those can be others', () => {
    for (const t of [2, 4]) expect(line({ s: 3, t }).trips).toBe(false);
    for (const t of [2, 6]) expect(line({ s: 5, t }, UNEVEN).trips).toBe(false);
  });
  it('keeps its wait where the other stop has as many at other times, or its times aren\'t known', () => {
    for (const later of [6, [6, 2], [2, 6], null] as const) {
      expect(line({ s: 3, t: 3 }, { later }).trips).toBe(false);
      expect(line({ s: 5, t: 5 }, { ...UNEVEN, later }).trips).toBe(false);
    }
  });
  it('counts every pattern of the line at the other stop, not only the last one read', () => {
    expect(line({ s: 3, t: 3 }, { more: [{ s: 3 }] }).trips).toBe(true);
    expect(line({ s: 3, t: 3 }, { later: 6, more: [{ s: 3 }] }).trips).toBe(false);
  });
  it('gives its trips where no bus leaves the other stop', () => {
    for (const counts of [{ s: 5 }, { s: 5, t: 0 }] as Counts[]) expect(line(counts, UNEVEN).trips).toBe(true);
  });
  it('leaves none of what it read on the line', () => {
    expect(line({ s: 5, t: 6 }, UNEVEN).left).toEqual([]);
  });
});
