/**
 * CIV-4789: route_frequency gives, per part of the day, each shared stretch of a route's branches (first and last stop),
 * its combined frequency by the one stop-combining rule (combinedReading) and each branch's own frequency as the card's
 * own lines read it, with no stop asked for (Round 5 AG15-AG17, AG29).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { PERIOD_KEYS } from '../shared/config';
import { PERIOD_MINUTES } from '../shared/rules/periods';
import { cardGroupLines } from '../shared/routeCardRows';
import { sharedRunEveryBranchServes } from '../shared/routeCardTrunk';
import { branchSharedFor, type BranchSharedSource } from './atlasData/branchShared';
import { cardModelFor } from './atlasData/cardLines';
import { combinedReading } from './tripData';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-52-saturday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);
const everyEight = Array.from({ length: 200 }, (_, i) => 5 * 60 + i * 8);
const seen: string[] = [];
const source: BranchSharedSource = {
  nameOf: id => `stop ${id}`,
  startsAt: async (id, _name, headsigns) => { seen.push(id); expect(headsigns.own.size).toBeGreaterThan(0); return everyEight; },
  combinedReading,
};

describe('route_frequency gives each branch and the shared stretch with no stop asked for (CIV-4789)', () => {
  it('names each shared stretch by the first and last stops every branch serves, as the hourly columns do (#1622)', async () => {
    let checked = 0;
    for (const period of PERIOD_KEYS) {
      const model = cardModelFor({ rows }, period);
      // CIV-6665: a Shared stretch line with no ends in the data gives readAt instead (shareStretchEnds-6665.test.ts).
      const got = (await branchSharedFor({ rows }, period, source)).filter(s => s.from);
      const expected = (model?.groups ?? []).filter(g => g.rows.length >= 2).map(g => sharedRunEveryBranchServes(g.rows.map(r => r.feature)));
      expect(got.length).toBeLessThanOrEqual(expected.length);
      got.forEach(s => { expect(expected.some(ids => s.from === `stop ${ids[0]}` && s.to === `stop ${ids[ids.length - 1]}`)).toBe(true); checked++; });
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('the combined figure is the card\'s own Shared stretch line (TTC 52 style data); each branch is the card\'s own line', async () => {
    let cardFigures = 0;
    for (const period of PERIOD_KEYS) {
      const model = cardModelFor({ rows }, period);
      const got = (await branchSharedFor({ rows }, period, source)).filter(s => s.from);
      const cardLines = (model?.groups ?? []).map((g, gi) => cardGroupLines(g, gi, model!.limitedWord, false));
      for (const s of got) {
        const w = PERIOD_MINUTES[period];
        if (s.combined) {
          expect(cardLines.flat().filter(l => l.shared).map(l => l.value)).toContain(s.combined.every);
          expect(s.combinedAtStop).toBeUndefined();
          cardFigures++;
        } else if (s.combinedAtStop) {
          const { at, ...reading } = s.combinedAtStop;
          expect(reading).toEqual(combinedReading(everyEight, w.start, w.end));
        }
        s.eachBranch.forEach(b => expect(cardLines.flat().map(l => ({ branch: l.label, every: l.value }))).toContainEqual(b));
        expect(s.eachBranch.length).toBeGreaterThanOrEqual(2);
      }
    }
    expect(cardFigures).toBeGreaterThan(0);
  });

  it('a route with no branches names no stretch of its own (CIV-6665: only the card\'s Shared stretch line, read at its stop)', async () => {
    const one = rows.filter(r => String(r.directionId) === '1').slice(0, 1);
    for (const period of PERIOD_KEYS) {
      for (const s of await branchSharedFor({ rows: one }, period, source)) {
        expect(s.combined).toBeDefined();
        expect(s.from).toBeUndefined();
        expect(s.combinedAtStop).toBeUndefined();
      }
    }
  });

  it('route_frequency attaches it to each period with its note, and works out no combined figure of its own', () => {
    const src = ['tools.ts', 'routePeriods.ts'].map(f => readFileSync(join(import.meta.dirname, f), 'utf8')).join('\n');
    expect(src).toMatch(/branchSharedFor\(r, p, branchSource, cardContext\)/);
    expect(src).toMatch(/combinedReading: trips\.combinedReading/);
    expect(src).toMatch(/branchSharedNote: MCP_ANSWER_NOTES\.branchShared/);
    expect(readFileSync(join(import.meta.dirname, 'atlasData/branchShared.ts'), 'utf8')).not.toMatch(/pooledReading|departureMerge/);
    expect(MCP_ANSWER_NOTES.branchShared).toMatch(/combined_frequency counts them/);
    expect(MCP_ANSWER_NOTES.branchShared).not.toMatch(/differ from combined|a minute or two/);
    expect(MCP_ANSWER_NOTES.branchShared).not.toMatch(/book|ride with/i);
  });
});
