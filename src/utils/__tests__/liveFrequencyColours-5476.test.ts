// CIV-5476 (Ryan picked 1): Studio Live's Frequency view colours each stretch by the live gap of the card row that covers it,
// on the main map's tier colours (the row dot's colour), and leaves a stretch with no live figure uncoloured (grey, dashed).
import { describe, expect, it } from 'vitest';
import { headwayToTierColor } from '../../../shared/colors';
import { liveFrequencySegments, networkFrequencySegments, stretchLiveGap, type LiveRowLine } from '../liveFrequencyColours';
import type { MapSegment } from '../../apps/live/components/routeMapModel';

const seg = (coordinates: [number, number][]): MapSegment => ({ fromStopId: 'a', toStopId: 'b', coordinates, value: 1, step: 1 });
const gap = (median: number) => ({ from: null, longest: median, median });
// A trunk along y = 43.65 from x = -79.40 to -79.38, then two branches: north and south of x = -79.38.
const trunk: [number, number][] = [[-79.40, 43.65], [-79.38, 43.65]];
const north: [number, number][] = [...trunk, [-79.38, 43.67]];
const south: [number, number][] = [...trunk, [-79.38, 43.63]];

describe('Frequency view: a stretch takes its card row\'s live gap (CIV-5476)', () => {
  it('one destination: its gap everywhere, shapes or not', () => {
    const rows: LiveRowLine[] = [{ shared: false, gap: gap(12), coordinates: null }];
    expect(stretchLiveGap(seg([[-70, 40], [-70.1, 40]]), rows)?.median).toBe(12);
  });

  it('branches: the trunk takes the shared stretch, a branch its own row', () => {
    const rows: LiveRowLine[] = [
      { shared: true, gap: gap(5), coordinates: null },
      { shared: false, gap: gap(10), coordinates: north },
      { shared: false, gap: gap(20), coordinates: south },
    ];
    expect(stretchLiveGap(seg([[-79.395, 43.65], [-79.39, 43.65]]), rows)?.median).toBe(5);
    expect(stretchLiveGap(seg([[-79.38, 43.655], [-79.38, 43.66]]), rows)?.median).toBe(10);
    expect(stretchLiveGap(seg([[-79.38, 43.645], [-79.38, 43.64]]), rows)?.median).toBe(20);
    // Off every row's shape: no figure.
    expect(stretchLiveGap(seg([[-79.30, 43.70], [-79.31, 43.70]]), rows)).toBeNull();
  });

  it('colours on the tier colours from the median gap, and a stretch with none draws as not measured', () => {
    const rows: LiveRowLine[] = [{ shared: false, gap: gap(14), coordinates: null }];
    const [s] = liveFrequencySegments([seg(trunk)], rows, 'default');
    expect(s.color).toBe(headwayToTierColor(14, 'default'));
    expect(s.step).toBeNull();
    const [none] = liveFrequencySegments([seg(trunk)], [{ shared: false, gap: null, coordinates: null }], 'default');
    expect(none.color).toBeUndefined();
    expect(none.step).toBeNull();
    expect(liveFrequencySegments([seg(trunk)], undefined, 'default')[0].color).toBeUndefined();
  });
});

describe('Frequency view on the network: each route and direction by its gaps now (CIV-5476 phase 2)', () => {
  it('colours a direction with a reading, leaves the other direction and unknown routes not measured', () => {
    const gaps = { agency: 'ttc', now: 0, routes: { '504': [{ directionId: 0, gap: gap(6) }, { directionId: 1, gap: null }] } };
    const segs: MapSegment[] = [
      { ...seg(trunk), route: '504', directionId: 0 },
      { ...seg(trunk), route: '504', directionId: 1 },
      { ...seg(trunk), route: '505', directionId: 0 },
    ];
    const [a, b, c] = networkFrequencySegments(segs, gaps, 'default');
    expect(a.color).toBe(headwayToTierColor(6, 'default'));
    expect(b.color).toBeUndefined();
    expect(c.color).toBeUndefined();
    expect(networkFrequencySegments(segs, null, 'default').every(x => x.color === undefined && x.step === null)).toBe(true);
  });
});

