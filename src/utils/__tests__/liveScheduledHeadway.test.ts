import { describe, expect, it } from 'vitest';
import { liveScheduledHeadway } from '../../../shared/liveScheduledHeadway';
import { branchDisplayPeriodHeadway } from '../../../shared/routeFacts';
import ttc96json from './fixtures/ttc-96-weekday.json';
import ttc29json from './fixtures/ttc-29-weekday.json';

// CIV-4165: the card's Combined row reads the main stretch (stretchMeta.main), no longer the branches' waits added up. This
// fixture predates stretchMeta, so each direction gets the main stretch value the card showed (every 6 one way, 9 the other).
const ttc96 = structuredClone(ttc96json) as unknown as GeoJSON.FeatureCollection;
for (const f of ttc96.features) {
  const p = f.properties as { directionId?: number; stretchMeta?: unknown };
  p.stretchMeta = { main: { stops: 40, refStop: 's', trips: 100, period: { midday: p.directionId === 1 ? 6 : 9 } }, tails: [] };
}
const ttc29 = ttc29json as unknown as GeoJSON.FeatureCollection;

// #1234: Live's "scheduled every N" is the route card's own number, not one pattern's.
describe('liveScheduledHeadway', () => {
  it('reads the card\'s Combined row where its branches are pooled (TTC 96 midday)', () => {
    // Each branch runs about every 17; together they run every 6 (one way) and every 9 (the other), as the card says.
    const own = ttc96.features
      .map(f => branchDisplayPeriodHeadway(f.properties as never, 'midday'))
      .filter((v): v is number => v != null);
    expect(Math.min(...own)).toBe(17);
    expect(liveScheduledHeadway(ttc96, 'ttc::96', 'Weekday', 'midday', 1)).toBe(6);
    expect(liveScheduledHeadway(ttc96, 'ttc::96', 'Weekday', 'midday', 0)).toBe(9);
  });

  it('with no direction picked, reads the more frequent direction', () => {
    expect(liveScheduledHeadway(ttc96, 'ttc::96', 'Weekday', 'midday', null)).toBe(6);
  });

  it('says nothing when the card shows no number (TTC 29 overnight)', () => {
    expect(liveScheduledHeadway(ttc29, 'ttc::29', 'Weekday', 'overnight', 1)).toBeNull();
  });

  it('says nothing for a route the layer does not have', () => {
    expect(liveScheduledHeadway(ttc29, 'ttc::999', 'Weekday', 'midday', null)).toBeNull();
  });
});

// CIV-5747 (Ryan, 2026-12-14: "why would we shown numbers in live when they dont run"): Live's scheduled figure is the
// route card's for the part of the day it is, so a rush-hour-only route has none at midday and one in the peak it runs.
// MiWay 108 (release-mxn9eixw, weekday): northbound in the AM peak, southbound in the PM peak, nothing at midday.
import miway108json from './fixtures/miway-108-weekday.json';
const miway108 = miway108json as unknown as GeoJSON.FeatureCollection;
describe('no scheduled figure in a part of the day a route does not run (CIV-5747)', () => {
  it('MiWay 108 has none at midday or late, and one in the AM peak', () => {
    expect(liveScheduledHeadway(miway108, 'miway::108', 'Weekday', 'midday', null)).toBeNull();
    expect(liveScheduledHeadway(miway108, 'miway::108', 'Weekday', 'late', null)).toBeNull();
    expect(liveScheduledHeadway(miway108, 'miway::108', 'Weekday', 'amPeak', null)).toEqual(expect.any(Number));
  });
});
