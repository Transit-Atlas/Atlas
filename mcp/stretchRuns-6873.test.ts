// CIV-6873, CIV-6872 (#2081, #2080): a shared stretch in a route answer lists only the branches whose trips run on it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { PERIOD_KEYS } from '../shared/config';
import { branchSharedFor, type BranchSharedSource } from './atlasData/branchShared';
import { isMoreThanOnePlace, stretchRunsOf, type StopVisits, type VisitsAt } from './atlasData/stretchRuns';
import { combinedReading } from './tripData';
import { MCP_ANSWER_NOTES } from './answerNotes';

const row = (stopOrder: string[], more: Partial<ShapeProperties> = {}) => ({ stopOrder, ...more }) as ShapeProperties;
const stretch = { stops: ['a', 'b', 'c', 'd', 'e'], size: 5, refStop: 'c' };
const window = { start: 540, end: 900 };
/** Trips as their stops in order, one every 10 minutes from 9 AM. */
const reader = (trips: string[][], from = 540): VisitsAt => async id => new Map(trips.flatMap((stops, t) => (stops.includes(id) ? [[t, [stops.indexOf(id), from + t * 10 + stops.indexOf(id)]] as const] : []))) as StopVisits;
const read = (rows: ShapeProperties[], trips: string[][], s = stretch, from = 540) => stretchRunsOf(rows, s, 0, window, reader(trips, from));

describe('which card rows run on the shared stretch', () => {
  const through = ['a', 'b', 'c', 'd', 'e'];
  it('tells along it, the other way and not on it (Kingston 702 via Division)', async () => {
    const back = [...through].reverse(), division = ['a', 'x', 'y', 'z'];
    expect(await read([row(through), row(back), row(division)], [through, back, division])).toEqual(['on', 'opposite', 'off']);
  });
  it('reads a short branch by its own trips, not those of the row it shares every stop but the last with (TTC 25A and 25C)', async () => {
    const long = ['n1', 'n2', ...through], short = ['n1', 'n2', 'bay'];
    expect(await read([row(long), row(short)], [long, long, short])).toEqual(['on', 'off']);
  });
  it('a loop back to its first stop still runs along the stretch', async () => {
    const loop = ['a', 'b', 'c', 'd'];
    expect(await read([row([...loop, 'a'])], [[...loop, 'a']], { stops: loop, size: 4, refStop: 'c' })).toEqual(['on']);
  });
  it('says nothing with no trips in the part of the day, no timetable, or under half the stretch listed', async () => {
    expect(await read([row(through)], [through], stretch, 1200)).toEqual([null]);
    expect(await stretchRunsOf([row(through)], stretch, 0, window, async () => null)).toEqual([null]);
    expect(await read([row(['q', 'r'])], [['q', 'r']], { ...stretch, size: 11 })).toEqual([null]);
  });
});

describe('a stretch is more than one place (UTA 830X at Provo Central)', () => {
  const own = (id: string) => id;
  it('one stop, or two bays of one station, is none; two stops are one', () => {
    expect(isMoreThanOnePlace(['a'], 1, own)).toBe(false);
    expect(isMoreThanOnePlace(['bay 1', 'bay 2'], 2, () => 'station')).toBe(false);
    expect(isMoreThanOnePlace(['a', 'b'], 2, own)).toBe(true);
  });
  it('trusts the release\'s count where the rows list only some of its stops', () => {
    expect(isMoreThanOnePlace(['bay 1'], 9, () => 'station')).toBe(true);
    expect(isMoreThanOnePlace([], 9, own)).toBe(true);
  });
});

describe('a card line read at one stop (UTA 830X)', () => {
  it('keeps the figure, names the stop and gives the buses that leave it, never a stretch', async () => {
    const FIX = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-52-saturday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
    const oneStop = FIX.features.map(f => {
      const copy = structuredClone(f.properties) as unknown as ShapeProperties & { stretchMeta?: { main?: { stops: number } | null } };
      if (copy.stretchMeta?.main) copy.stretchMeta.main.stops = 1;
      return copy;
    });
    const read = async (starts: number[]) => (await Promise.all(PERIOD_KEYS.map(p => branchSharedFor({ rows: oneStop }, p, { nameOf: id => `stop ${id}`, startsAt: async () => starts, combinedReading })))).flat().filter(s => s.combined);
    const leaving = await read(Array.from({ length: 200 }, (_, i) => 300 + i * 8)), noneLeaves = await read([]);
    expect(leaving.length).toBeGreaterThan(0);
    for (const s of leaving) {
      expect(s).toMatchObject({ oneStopOnly: true, readAt: expect.stringMatching(/^stop /) });
      expect([s.from, s.to, s.stops]).toEqual([undefined, undefined, undefined]);
    }
    expect(leaving.some(s => s.combinedAtStop?.every === 'every 8 min')).toBe(true);
    expect(noneLeaves.length).toBe(leaving.length);
    noneLeaves.forEach(s => expect(s.combinedAtStop).toBeUndefined());
    expect(MCP_ANSWER_NOTES.branchSharedOneStop).toMatch(/catch a bus there, answer with combinedAtStop, never combined/);
  });
});

describe('the branches an answer lists under a stretch', () => {
  const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-52-saturday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
  const rows = FIXTURE.features.map(f => f.properties as unknown as ShapeProperties);
  const base: BranchSharedSource = { nameOf: id => `stop ${id}`, startsAt: async () => [], combinedReading };
  const answer = (visitsAt?: VisitsAt) => Promise.all(PERIOD_KEYS.map(p => branchSharedFor({ rows }, p, { ...base, ...(visitsAt ? { visitsAt } : {}) })));

  it('is unchanged where the timetable can\'t say, or every branch runs on it', async () => {
    const without = await answer();
    expect(without.flat().some(s => s.combined && s.eachBranch.length >= 2)).toBe(true);
    expect(await answer(async () => null)).toEqual(without);
  });
  it('names no stretch where no two branches are left on it', async () => {
    // Every row's trips serve only that row's first and last stop, neither on the sampled stretch.
    const ends = new Set(rows.flatMap(r => [r.stopOrder?.[0], r.stopOrder?.at(-1)]));
    const visitsAt: VisitsAt = async id => (ends.has(id) ? new Map(Array.from({ length: 400 }, (_, t) => [t, [rows.some(r => r.stopOrder?.[0] === id) ? 0 : 99, 240 + t * 4]] as const)) : new Map());
    const before = (await answer()).flat().filter(s => s.combined && s.eachBranch.length >= 2), after = (await answer(visitsAt)).flat().filter(s => s.combined && s.eachBranch.length >= 2);
    expect(after.length).toBeLessThan(before.length);
  });
});
