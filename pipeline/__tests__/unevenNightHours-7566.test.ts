/**
 * CIV-7566: the build passes the buses that follow a day's night on to a line's hours, not those of the night before (stopDataPublish.ts). Made-up
 * stop: 11:05, 11:10 and 11:15 PM, then 1:50 AM. The day's own list starts with 12:20 AM, the night before's bus.
 */
import { describe, expect, it } from 'vitest';
import { publishStopData, type StopDataPublishContext } from '../stopDataPublish';
import type { PublishedStopValues } from '../rowStopValues';
import type { UnevenStops } from '../../shared/unevenStops';

const DAY = [20, 1385, 1390, 1395], NEXT_NIGHT = [1550];
const none: PublishedStopValues = { allStopHw: {}, allStopPeriodHw: {}, allStopPeriodCoverageHw: {}, worstWaitPeriodHw: {}, rangePeriodHw: {} };

const late = (own: number[], afterMidnight: number[]) => {
  const feature = { properties: {} } as unknown as StopDataPublishContext['feature'];
  publishStopData({
    feature, isMapless: true, maplessStopProjection: [{ stopId: 'A', t: 0, dev2: 0 }, { stopId: 'B', t: 1, dev2: 0 }], stopListHw: { A: 20, B: 20 },
    stopsById: new Map(), shapePts: [], MAX_STOP_DEV2: 1, options: undefined, allStopHw: { A: 20, B: 20 }, nightOnlyLine: false,
    departureValues: { ...none, allStopHw: { A: 20, B: 20 }, allStopPeriodHw: { A: { late: 20 }, B: { late: 20 } } }, arrivalOnlyStops: new Set<string>(),
    rushPeriodOverlay: new Map(), siblingRushOverlay: new Map(), pieceReading: false, departurePooled: null, ownMember: null, childToParent: new Map(),
    stopSharersFor: () => new Map(), poolKey: 'k', departureMetricMap: new Map(), stopDepsBySharedMember: new Map(), drawnPatternStops: () => [], stopGrade: () => null,
    stopDeparturesToward: () => null, readStop: () => ({}), absorbedStopValues: () => ({ branchStops: new Map() }), setPublishedStopTiers: () => {},
    ownLeavingAt: (stopId: string) => (stopId === 'A' ? own : []),
    sameSignAt: (stopId: string) => (stopId === 'A' ? [own, [], new Map(), afterMidnight, afterMidnight, new Map(), []] : [[], [], new Map(), [], [], new Map(), []]),
  } as unknown as StopDataPublishContext);
  return (feature.properties.stopUneven as UnevenStops | undefined)?.A?.own?.late;
};

describe('the hours a late line names are the night that follows (CIV-7566)', () => {
  it('names 11 PM and 1 AM, not the 12 AM of the night before', () => {
    expect(late(DAY, NEXT_NIGHT)).toMatchObject({ hours: [23, 25], buses: 4 });
  });

  it('names nothing where the next morning is not known', () => {
    expect(late(DAY, [])).toBeUndefined();
  });
});
