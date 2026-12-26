/**
 * CIV-6775: the MCP reads a card with the same marks the card does (markTripsLeftOut). Without them it said "1 trip from 10–11 PM" for WMATA
 * F50 to Ballston where the card says "Irregular": the data has one row there with 2 buses in the day, and the stretch has 35.
 * No other MCP test noticed the marks going missing, so a merge could have dropped them.
 */
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import f50 from '../shared/__tests__/fixtures/buses-in-no-row-6775.json';
import { cardLinesFor } from './atlasData/cardLines';

const ballston = f50[0].properties as unknown as ShapeProperties;
const words = (rows: ShapeProperties[]) => cardLinesFor({ rows }, 'evening').flatMap(d => d.lines.map(l => l.value));

describe("the MCP's card lines where the direction runs buses the data has no row for", () => {
  it('says "Irregular", as the card does', () => {
    expect(words([ballston])).toEqual(['Irregular']);
  });

  it('says the trips where the rows hold every bus on the stretch', () => {
    const alone = { ...ballston, stretchMeta: { ...ballston.stretchMeta, main: { ...ballston.stretchMeta!.main!, departuresByHour: { 22: 1, 23: 1 } } } } as ShapeProperties;
    expect(words([alone])[0]).toMatch(/^1 trip from 10/);
  });
});
