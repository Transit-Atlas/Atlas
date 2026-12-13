// CIV-5331: Live vehicles glide between reported positions along their route line, never past the newest report.
import { describe, expect, it } from 'vitest';
import { LiveMotion, glidePath, glidePointAlong, type LonLat } from '../liveMotion';
import { LIVE_GLIDE_MS } from '../rules/live';

// An L-shaped line: east 0.01° then north 0.01° (about 800 m and 1100 m at 43°N).
const line: LonLat[] = [[-79.80, 43.30], [-79.79, 43.30], [-79.79, 43.31]];

describe('glidePath', () => {
  it('follows the line round its corner between two points on it', () => {
    const path = glidePath([-79.795, 43.30], [-79.79, 43.305], line);
    expect(path).toEqual([[-79.795, 43.30], [-79.79, 43.30], [-79.79, 43.305]]);
  });
  it('runs straight when the next point is behind, or off the line', () => {
    expect(glidePath([-79.79, 43.305], [-79.795, 43.30], line)).toHaveLength(2);
    expect(glidePath([-79.795, 43.30], [-79.70, 43.40], line)).toHaveLength(2);
    expect(glidePath([-79.795, 43.30], [-79.79, 43.305], null)).toHaveLength(2);
  });
});

describe('glidePointAlong', () => {
  it('stays on the path and never passes its end', () => {
    const path: LonLat[] = [[0, 0], [0, 1]];
    expect(glidePointAlong(path, 0.5)[1]).toBeCloseTo(0.5);
    expect(glidePointAlong(path, 3)).toEqual([0, 1]);
    expect(glidePointAlong(path, -1)).toEqual([0, 0]);
  });
});

describe('LiveMotion', () => {
  it('draws a first report where it is, then glides to the next and stops there', () => {
    const m = new LiveMotion();
    m.report('a', [-79.795, 43.30], 0, line);
    expect(m.at('a', 0)).toEqual([-79.795, 43.30]);
    m.report('a', [-79.79, 43.305], 1000, line);
    const mid = m.at('a', 1000 + LIVE_GLIDE_MS / 2)!;
    expect(mid[1]).toBeGreaterThanOrEqual(43.30);
    expect(m.moving(1000 + LIVE_GLIDE_MS / 2)).toBe(true);
    expect(m.at('a', 1000 + LIVE_GLIDE_MS * 5)).toEqual([-79.79, 43.305]);
    expect(m.moving(1000 + LIVE_GLIDE_MS * 5)).toBe(false);
    // Follow eases the map to the newest report over what is left of the glide.
    expect(m.target('a', 1000 + LIVE_GLIDE_MS / 4)).toEqual({ at: [-79.79, 43.305], leftMs: LIVE_GLIDE_MS * 3 / 4 });
    expect(m.target('a', 1000 + LIVE_GLIDE_MS * 2)?.leftMs).toBe(0);
  });
  it('snaps a long jump and, with no motion (reduced motion), draws each report at once', () => {
    const m = new LiveMotion();
    m.report('a', [-79.80, 43.30], 0);
    m.report('a', [-79.50, 43.30], 10);
    expect(m.at('a', 11)).toEqual([-79.50, 43.30]);
    const still = new LiveMotion(0);
    still.report('b', [-79.80, 43.30], 0);
    still.report('b', [-79.799, 43.30], 10);
    expect(still.at('b', 10)).toEqual([-79.799, 43.30]);
  });
  it('forgets vehicles no longer reported', () => {
    const m = new LiveMotion();
    m.report('a', [0, 0], 0);
    m.keep(new Set());
    expect(m.at('a', 0)).toBeNull();
  });
});
