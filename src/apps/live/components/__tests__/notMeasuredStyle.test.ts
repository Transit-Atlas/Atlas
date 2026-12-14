import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NO_READING_COLOUR_VAR, NO_READING_CSS, NO_READING_OPACITY } from '../../../../styles';

// CIV-2912: "Under 0.5 min" and "Not measured" were near-identical greys, so not measured was dashed.
// CIV-5736 (Ryan, on Studio Live Halifax: "and in studio live why are there dotted lines idgi"; picked 1): no reading is
// plain faint grey on every Live map, strip and key, from one shared style, and stays apart from step 0's full grey.
const read = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

describe('no reading is plain faint grey, apart from step 0 (CIV-5736)', () => {
  it('is step 0\'s grey token, faint enough to read apart from step 0', () => {
    expect(NO_READING_COLOUR_VAR).toBe('--strip-delay-0');
    expect(NO_READING_OPACITY).toBeGreaterThan(0);
    expect(NO_READING_OPACITY).toBeLessThanOrEqual(0.5);
    expect(NO_READING_CSS).toBe(`color-mix(in srgb, var(--strip-delay-0) calc(${NO_READING_OPACITY} * 100%), transparent)`);
  });

  it('the map draws a segment with no figure on its own layer, faint and not dashed', () => {
    const layer = read('components/Interval/map/PageMapLayer.tsx');
    expect(layer).toMatch(/nm: s\.step == null && !s\.color \? 1 : 0/);
    const nm = layer.split('\n').find(l => l.includes("map.addLayer({ id: id('seg-nm')"))!;
    expect(nm).not.toMatch(/dasharray/);
    expect(nm).toMatch(/'line-opacity': \['\*', NO_READING_OPACITY,/);
    expect(layer).toMatch(/setPaintProperty\(id\('seg-nm'\), 'line-opacity', \['\*', NO_READING_OPACITY, segOpacity\]\)/);
    expect(layer).toMatch(/if \(step == null\) return cssVarColour\(NO_READING_COLOUR_VAR\)/);
    expect(read('components/Interval/map/mapHitTargets.ts')).toMatch(/layerId\('seg-nm'\)/);
  });

  it('the key and the strips use the same shared style, never a dashed one', () => {
    const key = read('apps/live/components/LiveMapKey.tsx');
    expect(key).toMatch(/NOT_MEASURED_SWATCH = \{ color: NO_READING_CSS \}/);
    expect(key).not.toMatch(/dashedLineSwatch/);
    const strip = read('apps/live/components/RouteStrip.tsx');
    expect(strip).toMatch(/if \(step == null\) return \{ background: NO_READING_CSS \}/);
    expect(strip).not.toMatch(/dashed var\(--text-dim\)/);
  });
});
