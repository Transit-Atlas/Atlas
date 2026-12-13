// CIV-5077: shrink-only baselines are one-way. A raise fails; a drop passes and is lowered on merge.
import { describe, expect, it } from 'vitest';
import { countsLowered, countsOver, countsUnder } from './baselineCounts.mjs';
import { shrinkAllowlist } from './shrink-rules-boundary';

describe('one-way baseline counts (CIV-5077)', () => {
  const listed = { 'src/a.ts': 3, 'src/b.ts': 1 };

  it('fails a raise and a new key', () => {
    expect(countsOver({ 'src/a.ts': 4, 'src/b.ts': 1 }, listed)).toEqual(['src/a.ts: 4 (baseline 3)']);
    expect(countsOver({ 'src/c.ts': 1 }, listed)).toEqual(['src/c.ts: 1 (baseline 0)']);
  });

  it('passes a drop, names it for the merge to lower, and lowers it without raising anything', () => {
    const now = { 'src/a.ts': 2 };
    expect(countsOver(now, listed)).toEqual([]);
    expect(countsUnder(now, listed)).toEqual(['src/a.ts: 2 (baseline 3)', 'src/b.ts: 0 (baseline 1)']);
    expect(countsLowered(listed, now)).toEqual({ 'src/a.ts': 2 });
    expect(countsLowered(listed, { 'src/a.ts': 9, 'src/new.ts': 1 })).toEqual({ 'src/a.ts': 3 });
  });

  it('lowers the rules boundary allowlist the same way, dropping an emptied row with its comment', () => {
    const text = [
      'export const KNOWN_COPIES = {',
      "  'index.html': { 'origin': 9 },",
      '  // CIV-1: why b is allowed.',
      "  'src/b.ts': { 'colour': 2 },",
      "  'src/c.ts': { 'colour': 1, 'definition': 2 },",
      '};',
    ].join('\n');
    const out = shrinkAllowlist(text, { 'index.html': { origin: 12 }, 'src/c.ts': { colour: 1, definition: 1 } });
    expect(out).toBe([
      'export const KNOWN_COPIES = {',
      "  'index.html': { 'origin': 9 },",
      "  'src/c.ts': { 'colour': 1, 'definition': 1 },",
      '};',
    ].join('\n'));
  });
});
