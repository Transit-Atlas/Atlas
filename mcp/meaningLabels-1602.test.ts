import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { periodFigure } from './atlasData/figures';
import { cardLinesFor } from './atlasData/cardLines';
import type { RouteRows } from './atlasData/routes';
import { PERIOD_KEYS } from '../shared/config';

// Atlas-Internal#1602 (CIV-5171): Brampton 511 weekday AM peak quoted "to Direction 1", a label the card no longer has: the range's
// meaning read the card's lines without the card's direction context. Every label a meaning quotes must be in the same period's cardLines.
const fx = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/brampton-511-weekday-civ5171.json'), 'utf8')) as { rows: RouteRows['rows']; context: { directionLabels?: Record<string, string>; features?: GeoJSON.Feature[] } };
const r = { key: '511', name: '511', shortName: '511', longName: 'Zum Steeles', mode: 'Bus', rows: fx.rows } as RouteRows;

describe('a meaning quotes only labels the same period\'s card lines carry (#1602)', () => {
  it('Brampton 511 AM peak names the card line, not "Direction 1"', () => {
    // CIV-5417: the card reads its until / from times at the measuring stop, so the "Direction 1" line (every 18, timed at its
    // last stop) is gone and the range tops out at the 511C's every 16; neither reading names "Direction 1".
    expect(periodFigure(r, 'amPeak').meaning).not.toContain('Direction 1');
    const f = periodFigure(r, 'amPeak', null, fx.context);
    expect(f.meaning).not.toContain('Direction 1');
    expect(f.meaning).toMatch(/^every 8 min to every 16 min across the card's lines/);
  });
  it('every quoted label, in every period, appears in that period\'s cardLines', () => {
    for (const p of PERIOD_KEYS) {
      const f = periodFigure(r, p, null, fx.context);
      const labels = new Set(cardLinesFor(r, p, fx.context).flatMap(d => d.lines.map(l => l.label)));
      for (const m of (f.meaning ?? '').matchAll(/the card's "([^"]+)" (?:line|row)|is the card's "([^"]+)" line/g)) expect(labels.has(m[1] ?? m[2]), `${p}: ${m[0]}`).toBe(true);
    }
  });
});
