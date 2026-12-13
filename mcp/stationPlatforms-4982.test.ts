import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { oneStationName, stopsNamed } from './atlasData/stopsNear';
import { placeParts } from '../shared/stopNameText';

// CIV-4982 (Atlas-Internal#1537): stop_frequency, stop_now and transfer_waits on MiWay's "Kipling Terminal" (or "Kipling
// Station") answered only "Several stops match", one name per platform, and transfer_waits called it "No stop has this ID".
// A name matching only one station's platforms now reads the station's stops together, as the map's station card does.
const at = (name: string, dLat = 0, dLon = 0) => ({ id: name, name, lat: 43.6372 + dLat, lon: -79.5357 + dLon, routeIds: ['1'] });
const kipling = [at('Kipling Terminal Platform 3'), at('Kipling Terminal Platform 4', 0.0002), at('Kipling Terminal Platform 6 Drop Off', 0.0004, 0.0003), at('Kipling Terminal Platform 14', 0.001, 0.001)];
const names = (stops: typeof kipling) => [...new Set(stops.map(s => s.name))];

describe("a station's platforms are read as one station (CIV-4982)", () => {
  it('reads MiWay Kipling Terminal platforms 3-14 as "Kipling Terminal", typed by either station word', () => {
    for (const typed of ['Kipling Terminal', 'Kipling Station']) {
      const seeds = stopsNamed(kipling, placeParts(typed));
      expect(oneStationName(seeds, names(seeds))).toBe('Kipling Terminal');
    }
  });

  it('still asks which where the names differ before their station word, or the stops spread past a station', () => {
    const two = [at('Kipling Terminal Platform 3'), at('Islington Terminal Platform 1', 0.0005)];
    expect(oneStationName(two, names(two))).toBeNull();
    const far = [at('Main Station Bay 1'), at('Main Station Bay 2', 0.02)];
    expect(oneStationName(far, names(far))).toBeNull();
    const street = [at('Kipling Ave at Dundas St'), at('Kipling Ave at Burnhamthorpe Rd', 0.0005)];
    expect(oneStationName(street, names(street))).toBeNull();
  });

  it('matchStopPlace takes the station before asking, and transfer_waits never calls a name an ID (guard)', () => {
    const src = readFileSync(new URL('./atlasData/stopsNear.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const station = oneStationName\(seeds, names\);\s*if \(station\) return \{ matched: station, at: seeds \};/);
    const transfer = readFileSync(new URL('./transferTools.ts', import.meta.url), 'utf8');
    expect(transfer).toContain('if (m.choices.length) return { agency: a.name, stopNotFound: stopQ, choices: m.choices, note: N.severalStops };');
    expect(transfer).toContain('note: closest.length ? N.noStopMatchClosest : N.noStopMatch');
  });
});
