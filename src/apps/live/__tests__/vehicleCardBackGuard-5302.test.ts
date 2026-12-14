// CIV-5302 (#1660, Ryan: "clicking back to live brings me to the wrong screen"): a vehicle card opened from a route card
// goes back to that card, named by the route; one opened from the map goes back to Live.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { vehicleCardBack } from '../liveVehicles/vehicleCardBack';
import { LIVE_TAB_LABEL } from '../../../../shared/noticeCopy';

describe('vehicleCardBack (CIV-5302)', () => {
  it('returns to the route card it came from', () => {
    expect(vehicleCardBack('route', '10 B-Line Express')).toEqual({ label: '10 B-Line Express', keepRoute: true });
  });
  it('returns to Live from the map', () => {
    expect(vehicleCardBack('map', '10 B-Line Express')).toEqual({ label: LIVE_TAB_LABEL, keepRoute: false });
  });
});

describe('Live wires every vehicle card open and its back link through it', () => {
  const src = readFileSync(resolve(__dirname, '..', 'LiveVehicles.tsx'), 'utf8');
  it('records where each card was opened from', () => {
    const opens = src.match(/setVehicleCard\(\{[^}]*\}\)/g) ?? [];
    expect(opens.length).toBeGreaterThanOrEqual(2);
    for (const o of opens) expect(o).toMatch(/from/);
  });
  it('keeps the route card on the way back from it', () => {
    expect(src).toMatch(/if \(!back\.keepRoute\) \{ setSelectedDirection\(null\); setSelectedRoute\(null\); \}/);
    expect(src).not.toMatch(/onBack=\{\(\) => \{ setVehicleCard\(null\); setSelectedRoute\(null\)/);
  });
});
