import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-5723 (Ryan: ""Live was not built to show live vehicle locations" is an obscene thing to say"): every Live agency's
 * Studio page draws its current vehicles, the figures page (TTC, Spokane) as well as a vehicles-only city (Halifax), with
 * the Live map's own vehicle layer through one hook (useStudioLiveVehicles), never a copy.
 */
const DIR = join(import.meta.dirname, '..');
const read = (f: string) => readFileSync(join(DIR, f), 'utf8');

describe('Studio Live draws current vehicles for every Live agency (CIV-5723)', () => {
  it('Live calls the vehicles hook before it picks a page, so every Live page draws them', () => {
    const live = read('Live.tsx');
    const body = live.slice(live.indexOf('export default function Live('));
    const hook = body.indexOf('useStudioLiveVehicles(');
    expect(hook).toBeGreaterThan(-1);
    expect(hook).toBeLessThan(body.indexOf('return '));
  });
  it('the hook draws them with the Live map\'s own vehicle layer and feeds', () => {
    const hook = read('useStudioLiveVehicles.ts');
    expect(hook).toMatch(/useLiveVehiclesMapOverlay\(\)/);
    expect(hook).toMatch(/useLiveFeeds\(/);
  });
  it('no other Studio file sets the vehicle layer itself', () => {
    const others = readdirSync(DIR).filter(f => /\.tsx?$/.test(f) && f !== 'useStudioLiveVehicles.ts' && /useLiveVehiclesMapOverlay\(/.test(read(f)));
    expect(others).toEqual([]);
  });
});
