import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { expression } from '@maplibre/maplibre-gl-style-spec';
import { DASHED_LINE, dashedWhere } from '../lineDash';
import { HISTORY_APPROXIMATE_PROP } from '../../../../../shared/historyYearMap';

// CIV-6429 (Ryan, 2026-12-20, picked 1): History years drawn as straight stop-to-stop lines (no published shape) are dashed,
// with no notice, through the map's one dash pattern.
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const evalProp = (spec: unknown, _prop: 'paint_line' | 'layout_line', key: string, props: Record<string, unknown>) => {
  const e = expression.createExpression(spec, key);
  if (e.result !== 'success') throw new Error(JSON.stringify(e.value));
  return e.value.evaluate({ zoom: 12 } as never, { properties: props } as never);
};

describe('History dashes its straight-line years (CIV-6429)', () => {
  const dash = dashedWhere(['==', ['get', HISTORY_APPROXIMATE_PROP], true]);

  it('a straight-line year is dashed with butt caps; a published shape stays solid and round', () => {
    expect(evalProp(dash.paint['line-dasharray'], 'paint_line', 'line-dasharray', { [HISTORY_APPROXIMATE_PROP]: true })).toEqual(DASHED_LINE);
    expect(evalProp(dash.paint['line-dasharray'], 'paint_line', 'line-dasharray', {})).toEqual([1, 0]);
    expect(evalProp(dash.cap, 'layout_line', 'line-cap', { [HISTORY_APPROXIMATE_PROP]: true })).toBe('butt');
    expect(evalProp(dash.cap, 'layout_line', 'line-cap', {})).toBe('round');
  });

  it('the History layer uses the shared dash, and its lines carry the mark from the year shape', () => {
    const layers = read('../mapLayers.ts');
    expect(layers).toMatch(/dashedWhere\(\['==', \['get', HISTORY_APPROXIMATE_PROP\], true\]\)/);
    expect(layers).toMatch(/'line-cap': dash\.cap/);
    expect(read('../useHistoryLayer.ts')).toMatch(/r\.approximate \? \{ \[HISTORY_APPROXIMATE_PROP\]: true \}/);
  });

  it('only lineDash names the route-line dash pattern', () => {
    expect(read('../PageMapLayer.tsx')).not.toMatch(/\[1\.5, 1\.5\]/);
  });
});
