import { describe, expect, it } from 'vitest';
import { buildStopRoutes, stopRowHeadway } from '../stopRoutes';

// CIV-7566: a line's trips are read at one of the card's stops. Where another can have buses they leave out, the line keeps today's words.
type Counts = Record<string, number>;
const PER = 'pmPeak', plain = (words: string | undefined) => words?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
/** A slow start that CIV-7605 leaves out where the line's own buses don't run it. */
const PACE = { from: 17 * 60, every: 20, before: 60 };
/** One line of a card of stops s and t, its buses at each, read at s: `marked` where they come unevenly there with no range to show. */
const line = (counts: Counts, { marked = false, wait = 90, more = [] as Counts[], moreLater = 0, slow = null as 'kept' | 'left out' | null, later = 2 as number | readonly [number, number] | null } = {}) => {
  const [first, last] = typeof later === 'number' ? [later, later] : later ?? [0, 0];
  const feature = (at: Counts, pattern = 0) => { const apart = pattern && moreLater; return ({ type: 'Feature', geometry: { type: 'LineString' }, properties: {
    routeId: '77', routeShortName: '77', agencySlug: 'mdt', day: 'Weekday', directionId: 0, headsign: 'Downtown Miami', stretchRole: 'tail', stretchIndex: 0,
    stopOrder: ['s', 't', 'end'], stopHeadways: { s: wait, t: wait }, stopPeriodHeadways: { s: { [PER]: wait }, t: { [PER]: wait } }, headwayByPeriod: { [PER]: wait },
    stopOwnDepartures: Object.fromEntries(Object.entries(at).map(([id, n]) => [id, { [PER]: n }])), stopOwnPeriodHeadways: { s: { [PER]: wait }, t: { [PER]: wait } },
    ...(slow ? { rowPeriodEdge: { [PER]: PACE } } : {}),
    stopPeriodEdges: { s: { [PER]: [15 * 60 + 17 + apart, 18 * 60 + 17 + apart, at.s], ...(slow === 'left out' ? { offPace: { [PER]: [PACE] }, offPaceWaits: { [PER]: [wait, wait] }, offPaceTrips: { [PER]: [15 * 60 + 17, 18 * 60 + 17, at.s] } } : {}) }, ...(later == null ? {} : { t: { [PER]: [15 * 60 + 17 + first + apart, 18 * 60 + 17 + last + apart, at.t] } }) }, departuresByHour: { 15: 1, 16: 1, 18: at.s - 2 },
    ...(marked ? { stopUneven: Object.fromEntries(['s', 't'].map(id => [id, { own: { [PER]: { low: 0, longest: 170 } } }])) } : {}),
  } }); };
  const features = [counts, ...more].map((at, i) => feature(at, i));
  const [route] = buildStopRoutes({ siblingIdsByAgency: { mdt: new Set(['s', 't']) }, routesByAgency: { mdt: new Set(['77']) },
    layers: { mdt: { type: 'FeatureCollection', features } } as never, day: 'Weekday', period: PER });
  const [row] = route.branches;
  return { trips: row.uneven === 'no number' || row.numberAsTrips != null, says: row.uneven || row.numberAsTrips != null ? plain(row.tripsText) : plain(row.periodText) ?? `every ${stopRowHeadway(row, PER)}`, words: plain(row.tripsText), left: Object.keys(row).filter(k => k === 'stopReads') };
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
  it('adds up two patterns with as many buses at other times, at its own stop or another', () => {
    for (const more of [[{ s: 3, t: 3 }], [{ s: 0, t: 3 }]] as Counts[][]) {
      expect(line({ s: 3, t: 3 }, { more, moreLater: 30 }).trips).toBe(false);
    }
    expect(line({ s: 3, t: 3 }, { more: [{ s: 3, t: 3 }] }).trips).toBe(true);
    expect(line({ s: 3 }, { more: [{ s: 3 }], moreLater: 30 }).trips).toBe(false);
  });
  it('gives its trips where no bus leaves the other stop', () => {
    for (const counts of [{ s: 5 }, { s: 5, t: 0 }] as Counts[]) expect(line(counts, UNEVEN).trips).toBe(true);
  });
  it('keeps what CIV-7605 made of the line, not the slow start that fix left out', () => {
    for (const [counts, options] of [[{ s: 3 }, {}], [{ s: 5 }, UNEVEN]] as const) {
      const every = 'marked' in options ? options.wait : 90, same = { ...counts, t: counts.s };
      expect(line(same, { ...options, slow: 'kept', later: 6 }).says).toBe('every 60 min, then every 20 from 5 PM');
      expect(line(same, { ...options, slow: 'left out', later: 6 }).says).toBe(`every ${every}`);
      expect(line(same, { ...options, slow: 'left out' }).says).toMatch(/^\d trips from /);
    }
  });
  it('leaves none of what it read on the line', () => {
    expect(line({ s: 5, t: 6 }, UNEVEN).left).toEqual([]);
  });
});
