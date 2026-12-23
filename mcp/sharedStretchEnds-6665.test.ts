// CIV-6665 (#2454): every Shared stretch line route_frequency prints has its stretch in branchShared. Its ends are the main
// stretch's own first and last stop (CIV-6491) where the data has them, else the stops every branch serves; with neither
// (Sound Transit 1 Line southbound: one row), the stop its figure is read at and how many stops it covers, never no word.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { PERIOD_KEYS } from '../shared/config';
import { cardGroupLines } from '../shared/routeCardRows';
import { branchSharedFor, type BranchSharedSource } from './atlasData/branchShared';
import { cardModelFor } from './atlasData/cardLines';
import { combinedReading } from './tripData';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-52-saturday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);
const source: BranchSharedSource = { nameOf: id => `stop ${id}`, startsAt: async () => [], combinedReading };
const withMain = (edit: (main: Record<string, unknown>) => void) => rows.map(r => {
  const copy = structuredClone(r) as ShapeProperties & { stretchMeta?: { main?: Record<string, unknown> | null } };
  if (copy.stretchMeta?.main) edit(copy.stretchMeta.main);
  return copy;
});
const sharedLineCount = (data: ShapeProperties[], period: (typeof PERIOD_KEYS)[number]) => {
  const model = cardModelFor({ rows: data }, period);
  return (model?.groups ?? []).filter((g, gi) => cardGroupLines(g, gi, model!.limitedWord, false).some(l => l.shared)).length;
};

describe('a Shared stretch line always has its stretch (CIV-6665)', () => {
  it('names the main stretch\'s own first and last stop where the data has them', async () => {
    const data = withMain(m => { m.first = 'FIRST'; m.last = 'LAST'; });
    let lines = 0;
    for (const period of PERIOD_KEYS) {
      const n = sharedLineCount(data, period);
      lines += n;
      const got = (await branchSharedFor({ rows: data }, period, source)).filter(s => s.combined);
      expect(got.length).toBe(n);
      got.forEach(s => { expect(s.from).toBe('stop FIRST'); expect(s.to).toBe('stop LAST'); });
    }
    expect(lines).toBeGreaterThan(0);
  });

  it('with no ends anywhere, gives the stop the line is read at and its stop count, and no ends', async () => {
    // One row per direction and no ends: no branch stops to fall back on.
    const data = withMain(m => { delete m.first; delete m.last; }).filter((r, i, all) => all.findIndex(o => String(o.directionId) === String(r.directionId)) === i);
    for (const period of PERIOD_KEYS) {
      const n = sharedLineCount(data, period);
      const got = await branchSharedFor({ rows: data }, period, source);
      expect(got.filter(s => s.combined).length).toBe(n);
      for (const s of got.filter(s => s.combined)) {
        expect(s.from).toBeUndefined();
        expect(s.to).toBeUndefined();
        expect(s.readAt).toMatch(/^stop /);
        expect(s.stops).toBeGreaterThan(0);
      }
    }
  });
});

describe('no stretch where the branches share none (CIV-6830)', () => {
  it('names no ends for branches that run opposite ways, and says so beside the card\'s own line', async () => {
    let before = 0, said = 0;
    for (const period of PERIOD_KEYS) {
      const model = cardModelFor({ rows }, period);
      before += (await branchSharedFor({ rows }, period, source)).filter(s => s.eachBranch.length >= 2).length;
      // Turn one branch of each direction round.
      const turned = new Set((model?.groups ?? []).filter(g => g.rows.length >= 2).map(g => g.rows[0].feature.headsign));
      const data = rows.map(r => (turned.has(r.headsign) ? { ...r, stopOrder: [...(r.stopOrder ?? [])].reverse() } : r) as ShapeProperties);
      for (const s of (await branchSharedFor({ rows: data }, period, source)).filter(s => s.eachBranch.length >= 2)) {
        expect(s.from).toBeUndefined();
        expect(s.stops).toBeUndefined();
        expect(s.combinedAtStop).toBeUndefined();
        expect(s.combined).toBeDefined();
        expect(s.readAt).toMatch(/^stop /);
        expect(s.someBranchesRunOppositeWays).toBe(true);
        said++;
      }
    }
    expect(before).toBeGreaterThan(0);
    expect(said).toBeGreaterThan(0);
  });

  it('two bays of one station are the stop the figure is read at, never a from and a to', async () => {
    const data = withMain(m => { m.first = 'BAY 13'; m.last = 'BAY 16'; });
    let read = 0;
    for (const period of PERIOD_KEYS) {
      const got = (await branchSharedFor({ rows: data }, period, { ...source, parentOf: id => (id.startsWith('BAY') ? 'STATION' : null) })).filter(s => s.combined);
      got.forEach(s => { expect(s.from).toBeUndefined(); expect(s.readAt).toMatch(/^stop /); read++; });
    }
    expect(read).toBeGreaterThan(0);
  });
});
