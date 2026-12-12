import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { minutesPerTrip } from '../../../shared/hourWait';

/**
 * CIV-4259 (refactor, CIV-3534): an hour's trip count becomes minutes between trips only through minutesPerTrip
 * (shared/hourWait.ts), never a retyped `60 / trips`.
 */
const RETYPED = /\b60\s*\/\s*\(?\s*[A-Za-z_.]*(?:trips|departures)\b/i;
const files = execFileSync('git', ['ls-files', 'shared', 'src', 'mcp', 'scripts', 'pipeline', 'local-api', 'workers'], { encoding: 'utf8' })
  .split('\n').filter(f => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$|__tests__\//.test(f) && f !== 'shared/hourWait.ts');

describe('an hour\'s trips become minutes only through minutesPerTrip (CIV-4259)', () => {
  it('gives 60 / trips', () => {
    expect(minutesPerTrip(4)).toBe(15);
    expect(minutesPerTrip(3)).toBe(20);
    expect(minutesPerTrip(7)).toBe(60 / 7);
  });
  it('no file retypes 60 / trips', () => {
    const found = files.filter(f => RETYPED.test(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')));
    expect(found).toEqual([]);
  });
});
