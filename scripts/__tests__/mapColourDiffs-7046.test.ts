import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { buildEffectiveHeadwayColorExpression } from '../../src/components/Interval/map/routeStyle';
import { PERIOD_KEYS } from '../../shared/config.js';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize.js';
import { routeFilterTileProps } from '../../shared/routeHeadwayFilter.js';
import { PUBLIC_TIER_MAXES } from '../../shared/rules/frequency.js';
import { diffAgencyRows, mapColourNote } from '../audit/compare-dry-runs.js';
import { loadMapColourCode, MAP_COLOUR_PERIODS, mapLineColour, NO_LINE, OWN_MAP_COLOURS } from '../audit/mapColourDiffs.js';

type Props = Record<string, unknown>;
const each = (v: number) => Object.fromEntries(PERIOD_KEYS.map(p => [p, v]));
const row = (h: number, over: Props = {}): { properties: Props } => ({ properties: { routeId: '20', routeShortName: '20', day: 'Weekday', directionId: 0, headsign: 'Kennedy Plaza',
  tier: '15', headway: h, headwayByPeriod: each(h), headwayByPeriodSustained: Object.fromEntries(PERIOD_KEYS.map(p => [p, true])), maxGapByPeriod: each(h), ...over } });
const loaded = (r: ReturnType<typeof row>) => { normalizeRouteFilterFeatures([r] as never); return r; };
/** One value either side of every grade, so each colour is met. */
const HEADWAYS = PUBLIC_TIER_MAXES.flatMap(m => [m, m + 1]);

describe('the dry-run report reads map colours by the map\'s own rule (CIV-7046)', () => {
  it('gives the colour the map\'s paint expression gives, in every part of the day', () => {
    const met = new Set<string>();
    for (const period of MAP_COLOUR_PERIODS) {
      const made = createExpression(buildEffectiveHeadwayColorExpression(period, 'default'), 'layers[0].paint.line-color');
      if (made.result !== 'success') throw new Error(JSON.stringify(made.value));
      for (const h of HEADWAYS) {
        const p = loaded(row(h)).properties;
        const ours = mapLineColour(OWN_MAP_COLOURS, p, period);
        if (ours === NO_LINE) continue;
        met.add(ours);
        expect(ours, `${period} every ${h}`).toBe(made.value.evaluate({ zoom: 12 }, { type: 'LineString', properties: routeFilterTileProps(p) } as never));
      }
    }
    expect(met.size).toBeGreaterThan(3);
  });

  it('counts a line that changes colour in one part of the day though its stored tier is the same', () => {
    const slower = { ...each(12), evening: 45 };
    const diffs = diffAgencyRows('ripta', [loaded(row(12))], [loaded(row(12, { headwayByPeriod: slower, maxGapByPeriod: slower }))]).filter(d => d.kind === 'map colours');
    expect(diffs.map(d => d.what)).toContain('evening');
    expect(diffs.map(d => d.what)).not.toContain('midday');
    expect(mapColourNote(diffs)).toContain('on 1 route at 1 agency');
  });

  it('says "no line" where the map draws none: a line with no trips of its own in that part of the day (CIV-6315)', () => {
    const gone = loaded(row(30, { nt_evening: true }));
    const diffs = diffAgencyRows('mbta', [loaded(row(30))], [gone]).filter(d => d.kind === 'map colours');
    expect(diffs.map(d => [d.what, d.change])).toEqual([['evening', NO_LINE]]);
    expect(diffAgencyRows('mbta', [gone], [loaded(row(60, { nt_evening: true }))]).filter(d => d.what === 'evening' && d.kind === 'map colours')).toEqual([]);
  });

  it('does not count a stored tier that moves no colour, and keeps it under card rows', () => {
    const diffs = diffAgencyRows('ripta', [loaded(row(12))], [loaded(row(12, { tier: '30' }))]);
    expect(diffs.map(d => [d.kind, d.what])).toEqual([['card rows', 'tier']]);
  });

  it('reads each side with its own code', () => {
    const rows = [loaded(row(12))];
    const other = { ...OWN_MAP_COLOURS, routeFilterColourHeadway: () => 60 };
    expect(diffAgencyRows('ripta', rows, rows, { base: other, change: OWN_MAP_COLOURS }).filter(d => d.kind === 'map colours')).toHaveLength(MAP_COLOUR_PERIODS.filter(p => mapLineColour(OWN_MAP_COLOURS, rows[0].properties, p) !== NO_LINE).length);
  });

  it('loads the base checkout\'s rule from its files, and refuses one that has none', async () => {
    const code = await loadMapColourCode(join(import.meta.dirname, '../..'));
    expect(mapLineColour(code, loaded(row(12)).properties, 'midday')).toBe(mapLineColour(OWN_MAP_COLOURS, loaded(row(12)).properties, 'midday'));
    await expect(loadMapColourCode('/nowhere')).rejects.toThrow();
  });

  it('never types a colour or grade of its own', () => {
    const text = readFileSync(join(import.meta.dirname, '../audit/mapColourDiffs.ts'), 'utf8');
    expect(text).not.toMatch(/#[0-9a-f]{6}|<=\s*\d|\.tier\b/i);
  });
});
