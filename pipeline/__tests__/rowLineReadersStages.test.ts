import { describe, expect, it } from 'vitest';
import { makeRowLineReaders, type RowLineContext } from '../rowLineReaders.js';
import { HEADLINE_WINDOWS } from '../headway-utils.js';

// Only the fields the pieces under test read; the rest of the context is never touched by them.
function readers(over: Partial<RowLineContext>) {
  const ctx = {
    feature: { properties: { headway: 10, tier: '10' } },
    day: 'Saturday',
    platformStations: { remapped: new Set<string>(['T']) },
    metricStopMap: new Map([['T', [600, 610]]]),
    ownMetricStopMap: new Map([['T', [600]], ['A', [700]]]),
    stopMetricMap: new Map<string, number[]>(),
    ...over,
  } as unknown as RowLineContext;
  return makeRowLineReaders(ctx);
}

describe('makeRowLineReaders pieces', () => {
  it('terminalReadTimes reads the station map for a remapped platform and the own map otherwise', () => {
    const r = readers({});
    expect(r.terminalReadTimes('T')).toEqual([600, 610]);
    expect(r.terminalReadTimes('A')).toEqual([700]);
    expect(r.terminalReadTimes(null)).toBeUndefined();
  });

  it('lineRunsByDay is true when at least half the departures fall in the daytime window', () => {
    const inDay = HEADLINE_WINDOWS.allDay.start;
    const night = HEADLINE_WINDOWS.allDay.end + 1;
    expect(readers({ stopMetricMap: new Map([['A', [inDay, night]]]) }).lineRunsByDay()).toBe(true);
    expect(readers({ stopMetricMap: new Map([['A', [inDay, night, night]]]) }).lineRunsByDay()).toBe(false);
  });

  it('settleTierOnStops moves the tier down to the worst published stop grade and reads the value set later', () => {
    const feature = { properties: { headway: 10, tier: '10' } };
    const r = readers({ feature: feature as unknown as RowLineContext['feature'] });
    expect(r.getPublishedStopTiers()).toBeNull();
    r.settleTierOnStops([]);
    expect(feature.properties.tier).toBe('10');
    r.setPublishedStopTiers({ A: '10', B: '30' });
    r.settleTierOnStops(['A', 'B']);
    expect(feature.properties.tier).toBe('30');
  });
});
