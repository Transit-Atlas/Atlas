/**
 * #2233 (CIV-4371): stop_frequency at RFTA's Rubey Park listed "Rubey Park" as where BG, CL, CM and MV were headed. A
 * headsign that names the stop being read is a loop back here, so the row names no destination and says it loops back.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { branchNamesStop } from '../shared/format';

describe('a stop does not list itself as a destination (#2233)', () => {
  it('sees a headsign naming the stop, whatever its case or punctuation', () => {
    expect(branchNamesStop('Rubey Park', 'BG', 'Burlingame', 'Rubey Park')).toBe(true);
    expect(branchNamesStop('RUBEY PARK', 'BG', 'Burlingame', 'Rubey Park')).toBe(true);
    expect(branchNamesStop('BG - Rubey Park', 'BG', 'Burlingame', 'Rubey Park')).toBe(true);
  });
  it('keeps a headsign naming somewhere else, or only part of the stop name', () => {
    expect(branchNamesStop('Forge Rd + Molly Ct', 'BG', 'Burlingame', 'Rubey Park')).toBe(false);
    expect(branchNamesStop('Rubey', 'BG', 'Burlingame', 'Rubey Park')).toBe(false);
    expect(branchNamesStop(null, 'BG', 'Burlingame', 'Rubey Park')).toBe(false);
    expect(branchNamesStop('Rubey Park', 'BG', 'Burlingame', '')).toBe(false);
  });
  it('is what stop_frequency reads for each destination row', () => {
    const src = readFileSync(join(import.meta.dirname, 'atlasData/stopsNear.ts'), 'utf8');
    expect(src).toMatch(/branchNamesStop\(b\.headsign, sr\.shortName, sr\.longName, name\)/);
    expect(src).toMatch(/towards: here \? null :/);
  });
});
