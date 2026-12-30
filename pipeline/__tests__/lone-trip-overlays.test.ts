/**
 * CIV-4659 guards. A lone trip counts in the stop card's per-stop figures only (stopHeadways, stopPeriodHeadways, coverage, range lows):
 * never in a piece, shared-stretch overlay or "departures toward" reading, and never at the price of a stop's figure.
 */
import { describe, expect, it } from 'vitest';
import { publishStopData, type StopDataPublishContext } from '../stopDataPublish';
import { withLoneDepartures, type PublishedStopValues } from '../rowStopValues';
import { sustainedMedianHeadwayInWindow } from '../headway-utils';

const empty = (): PublishedStopValues => ({ allStopHw: {}, allStopPeriodHw: {}, allStopPeriodCoverageHw: {}, worstWaitPeriodHw: {}, rangePeriodHw: {} });

describe('publishStopData keeps overlays lone-free (CIV-4659)', () => {
  const lonefree = { ...empty(), allStopHw: { A: 20, B: 20 }, allStopPeriodHw: { A: { amPeak: 20 }, B: { amPeak: 20 } } };
  const withLone = { ...empty(), allStopHw: { A: 12, B: 20 }, allStopPeriodHw: { A: { amPeak: 12 }, B: { amPeak: 20 } }, rangePeriodHw: { A: { midday: [10, 30] as [number, number] } } };
  const run = (loneDepartureValues?: PublishedStopValues) => {
    const feature = { properties: {} } as unknown as StopDataPublishContext['feature'];
    const towardArgs: unknown[] = [];
    const ctx = {
      feature, isMapless: true, maplessStopProjection: [{ stopId: 'A', t: 0, dev2: 0 }, { stopId: 'B', t: 1, dev2: 0 }], stopListHw: { A: 20, B: 20 },
      stopsById: new Map(), shapePts: [], MAX_STOP_DEV2: 1, options: undefined, allStopHw: { A: 20, B: 20 }, nightOnlyLine: false,
      departureValues: lonefree, loneDepartureValues, arrivalOnlyStops: new Set<string>(), rushPeriodOverlay: new Map(), siblingRushOverlay: new Map(), pieceReading: false,
      departurePooled: null, ownMember: null, childToParent: new Map(), stopSharersFor: () => new Map(), poolKey: 'k', departureMetricMap: new Map(),
      stopDepsBySharedMember: new Map(), drawnPatternStops: () => [], stopGrade: () => null,
      stopDeparturesToward: (_ids: readonly string[], published: unknown) => { towardArgs.push(structuredClone(published)); return null; },
      readStop: () => ({}), absorbedStopValues: () => ({ branchStops: new Map() }), setPublishedStopTiers: () => {},
    } as unknown as StopDataPublishContext;
    publishStopData(ctx);
    return { props: feature.properties as Record<string, unknown>, towardArgs };
  };

  it('the stop card fields gain the lone departures', () => {
    const { props } = run(withLone);
    expect(props.stopHeadways).toEqual({ A: 12, B: 20 });
    expect(props.stopPeriodHeadways).toEqual({ A: { amPeak: 12, midday: 30 }, B: { amPeak: 20 } });
    expect(props.stopPeriodRangeLows).toEqual({ A: { midday: 10 } });
  });

  it('the departures-toward (and piece) readings get the same stop values with and without the lone trip', () => {
    expect(run(withLone).towardArgs).toEqual(run(undefined).towardArgs);
    expect(run(withLone).towardArgs[0]).toEqual({ A: { amPeak: 20 }, B: { amPeak: 20 } });
  });
});

describe('a stop that gains a lone trip never loses its figure (CIV-4659)', () => {
  // The reader of the all-day window (sustainedMedianHeadwayInWindow) refuses a window where one gap dominates: a lone 9 PM trip
  // after five morning trips every 30 makes a 10-hour gap, so the lone-augmented reading would publish nothing.
  const readAllDay = (stopMap: Map<string, number[]>): PublishedStopValues => {
    const out = empty();
    for (const [stop, times] of stopMap) {
      const v = sustainedMedianHeadwayInWindow([...times].sort((a, b) => a - b), 360, 1320, 3, undefined, true);
      if (v != null) out.allStopHw[stop] = v;
    }
    return out;
  };
  const own = [480, 510, 540, 570, 600];
  const values = readAllDay(new Map([['A', own]]));

  it('the fixture really loses it without the fallback', () => {
    expect(values.allStopHw.A).toBe(30);
    expect(readAllDay(new Map([['A', [...own, 1260]]])).allStopHw.A).toBeUndefined();
  });

  it('keeps the lone-free value where the lone-augmented reading publishes nothing', () => {
    const read = withLoneDepartures(values, { A: [1260] }, new Map([['A', own]]), null, (stopMap) => readAllDay(stopMap));
    expect(read.allStopHw.A).toBe(30);
  });

  it('keeps a period value and its coverage the same way', () => {
    const before: PublishedStopValues = { ...empty(), allStopPeriodHw: { A: { midday: 30 } }, allStopPeriodCoverageHw: { A: { midday: 30 } as never } };
    const read = withLoneDepartures(before, { A: [700] }, new Map([['A', own]]), null, () => empty());
    expect(read.allStopPeriodHw.A).toEqual({ midday: 30 });
    expect(read.allStopPeriodCoverageHw.A).toEqual({ midday: 30 });
  });

  it('still takes the lone-augmented value where the stop has one', () => {
    const read = withLoneDepartures(values, { A: [700] }, new Map([['A', own]]), null, () => ({ ...empty(), allStopHw: { A: 20 } }));
    expect(read.allStopHw.A).toBe(20);
  });
});
