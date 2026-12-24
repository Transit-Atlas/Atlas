/**
 * CIV-4792: route_frequency's cardLines name each direction as the route card does: the agency's own words (config directionLabels,
 * the card's routeDirectionOverrides) first, else the card's labelling (labelDirectionGroups) of each direction's line made from its
 * stops in order, but only where every direction in the period has a stop list (Kingston 2: a short span row with none). Compared
 * with the card on 21 routes, that rule left no label that differs, only null. No direction word is typed in the MCP.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { labelDirectionGroups } from '../shared/directionLabel';
import { routeDirectionOverrides } from '../shared/routeCardDirectionGroups';
import { PERIOD_KEYS } from '../shared/config';
import { cardLinesFor, directionFeaturesFromStops } from './atlasData/cardLines';

const root = join(import.meta.dirname, '..');
const FIXTURE = JSON.parse(readFileSync(join(root, 'src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);
const periodWithBoth = PERIOD_KEYS.find(p => cardLinesFor({ rows }, p).length === 2)!;
const rfta = JSON.parse(readFileSync(join(root, 'config/agencies/rfta.json'), 'utf8')) as { directionLabels: Record<string, Record<string, string>> };
const overrides = routeDirectionOverrides([{ slug: 'rfta', directionLabels: rfta.directionLabels }], 'rfta', 'HC').directionLabels!;

// The fixture holds no coordinates: its stops are laid on a straight line, in the order direction 1's longest pattern runs them.
const order = rows.find(r => r.directionId === 1)!.stopOrder as string[];
const stops = new Map(order.map((id, i) => [id, { lat: 43.6 + i * 0.002, lon: -79.4 }]));

describe('cardLines directions (CIV-4792)', () => {
  it('with no agency words the direction stays null', () => {
    expect(cardLinesFor({ rows }, periodWithBoth).map(d => d.direction)).toEqual([null, null]);
    expect(cardLinesFor({ rows }, periodWithBoth, {}).map(d => d.direction)).toEqual([null, null]);
  });

  it('the agency\'s own words (config directionLabels, as the card reads them) name each direction', () => {
    const got = cardLinesFor({ rows }, periodWithBoth, { directionLabels: overrides });
    expect(got.map(d => d.direction).sort()).toEqual(Object.values(overrides).sort());
  });

  it('a direction the agency does not name stays null', () => {
    const only0 = { '0': overrides['0'] };
    const got = cardLinesFor({ rows }, periodWithBoth, { directionLabels: only0 });
    expect(got.map(d => d.direction).filter(Boolean)).toEqual([only0['0']]);
    expect(got.filter(d => d.direction == null).length).toBe(1);
  });

  it('a direction takes the label the card\'s own labelling gives its line, from the stops in order', () => {
    const features = directionFeaturesFromStops(rows, stops);
    expect(features.every(f => f.geometry.type === 'LineString')).toBe(true);
    const expected = labelDirectionGroups(features, [0, 1]);
    const got = cardLinesFor({ rows }, periodWithBoth, { features });
    expect(got.map(d => d.direction).sort()).toEqual([expected.get(0), expected.get(1)].sort());
    expect(got.every(d => d.direction)).toBe(true);
  });

  it('the agency\'s words win over the stop lines', () => {
    const got = cardLinesFor({ rows }, periodWithBoth, { features: directionFeaturesFromStops(rows, stops), directionLabels: overrides });
    expect(got.map(d => d.direction).sort()).toEqual(Object.values(overrides).sort());
  });

  it('a route where one direction has no stop list gets no stop-based label for any direction (Kingston 2)', () => {
    const noOne = rows.map(r => (r.directionId === 1 ? { ...r, stopOrder: undefined } : r)) as unknown as ShapeProperties[];
    const features = directionFeaturesFromStops(noOne, stops);
    expect(new Set(features.map(f => (f.properties as { directionId: number }).directionId))).toEqual(new Set([0]));
    expect(cardLinesFor({ rows: noOne }, periodWithBoth, { features }).map(d => d.direction)).toEqual([null, null]);
    // the agency's word for one direction still labels that one
    const only0 = { '0': overrides['0'] };
    expect(cardLinesFor({ rows: noOne }, periodWithBoth, { features, directionLabels: only0 }).map(d => d.direction).filter(Boolean)).toEqual([only0['0']]);
  });

  it('a direction whose destination the agency sets reads that name on its rows, as the card does (St. Lawrence 71, CIV-6277)', () => {
    const labels = (context?: Parameters<typeof cardLinesFor>[2]) => cardLinesFor({ rows }, periodWithBoth, context).map(d => d.lines.map(l => l.label));
    const plain = labels(), named = labels({ directionHeadsigns: { '0': 'The Arc - Massena' } });
    const changed = named.filter((lines, i) => JSON.stringify(lines) !== JSON.stringify(plain[i]));
    expect(changed).toHaveLength(1);
    expect(changed[0].some(label => label.includes('The Arc - Massena'))).toBe(true);
    // The store hands both settings on, by the route card's own lookup.
    const config = JSON.parse(readFileSync(join(root, 'config/agencies/st-lawrence.json'), 'utf8')) as { directionHeadsigns: Record<string, Record<string, string>> };
    expect(routeDirectionOverrides([{ slug: 'st-lawrence', ...config }], 'st-lawrence', '71').directionHeadsigns).toEqual({ '0': 'The Arc - Massena' });
  });

  it('route_frequency reads the agency\'s words for each answer', () => {
    const src = readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8');
    expect(src).toMatch(/cardDirectionContext\(a, r\)/);
  });
});
