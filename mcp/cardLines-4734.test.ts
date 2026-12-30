/**
 * CIV-4734 (Atlas-Internal#1507): route_frequency gives, for each part of the day, the route card's own direction and
 * branch lines (the card model's cardGroupLines), so it can't give a branch or direction figure the card doesn't.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { buildDirectionGroups } from '../shared/routeCardDirectionGroups';
import { buildRouteCardModel, cardGroupLines } from '../shared/routeCardRows';
import { routeCardDirectionOrder } from '../shared/routeCardRoute';
import { PERIOD_KEYS } from '../shared/config';
import { cardLinesFor } from './atlasData/cardLines';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);

describe('route_frequency gives the route card lines (#1507)', () => {
  it('each period reads exactly the lines the card model gives its directions', () => {
    let checked = 0;
    for (const period of PERIOD_KEYS) {
      const directions = routeCardDirectionOrder(rows, period);
      const card = { routeShortName: rows[0].routeShortName ?? null, routeLongName: rows[0].routeLongName ?? null, directions };
      const model = buildRouteCardModel({ ...card, directionGroups: buildDirectionGroups(card, period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      const expected = model.doesNotRun || model.hasPeriodService === false ? [] : model.groups.map((g, gi) => cardGroupLines(g, gi, model.limitedWord, false).map(({ label, value }) => ({ label, value }))).filter(l => l.length);
      expect(cardLinesFor({ rows }, period).map(d => d.lines)).toEqual(expected);
      checked += expected.length;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('a card line carries the card\'s own words (an every figure)', () => {
    const lines = PERIOD_KEYS.flatMap(p => cardLinesFor({ rows }, p)).flatMap(d => d.lines);
    expect(lines.some(l => /every \d+/.test(l.value))).toBe(true);
  });

  it('route_frequency attaches them to each period and says which measure each figure is', () => {
    const src = ['tools.ts', 'routePeriods.ts'].map(f => readFileSync(join(import.meta.dirname, f), 'utf8')).join('\n');
    expect(src).toMatch(/cardPeriodFor\(r, p, cardContext, stopName, lastBuses\)/);
    expect(src).toMatch(/cardLinesNote: MCP_ANSWER_NOTES\.cardLines/);
    expect(MCP_ANSWER_NOTES.cardLines).toMatch(/name which measure each figure is/);
  });
});
