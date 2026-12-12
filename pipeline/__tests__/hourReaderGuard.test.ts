import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as headway from '../headway-utils';

// CIV-4878 (CIV-4858 copies): one hour-by-hour reader. The map's headwayByHour read the older middle-gap rule while the
// card's hour chart read Ryan's CIV-4252 rule ("the middle gap between that hour's departures, or its average gap if that
// is longer. Departures in the same minute count as one"). computeHourFigures is now the only one: no other pipeline
// code calls the hour window reader, and the old reader stays gone.
const ROOT = join(import.meta.dirname, '..');
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  if (name === '__tests__' || name === 'node_modules') return [];
  return statSync(path).isDirectory() ? files(path) : name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
});

describe('one hour-by-hour reader (CIV-4878)', () => {
  it('calls the hour window reader only inside computeHourFigures', () => {
    const calls = files(ROOT).flatMap(f => {
      const text = readFileSync(f, 'utf8');
      const n = (text.match(/adaptiveMedianHeadwayInWindow\(/g) ?? []).length;
      const defined = /export function adaptiveMedianHeadwayInWindow\(/.test(text) ? 1 : 0;
      return n - defined > 0 ? [`${relative(ROOT, f)}: ${n - defined}`] : [];
    });
    expect(calls).toEqual(['headway/periods.ts: 1']);
  });

  it('has no second hour reader exported', () => {
    expect(Object.keys(headway).filter(k => /^computeHour(Headways|Figures)$/.test(k))).toEqual(['computeHourFigures']);
  });
});
