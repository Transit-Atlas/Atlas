import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { feedDateRefusal } from '../archiveSelection';
import { isPastWeekRun, listLiveDifferences } from '../pastWeekRun';
import type { GateFlag } from '../releaseDiffRules';

const NOW = new Date('2026-12-24T02:00:00Z');
const flag = (name: GateFlag['flag'], level: GateFlag['level'] = 'red'): GateFlag => ({ slug: 'roam', flag: name, level, message: 'm' });

describe('a dry run of a past week builds the agencies the live site has moved on from (CIV-7101)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it("only a pin well before the real time is a past week: a run's own start, or a later week, isn't", () => {
    const pinned = (at: string) => { vi.stubEnv('ATLAS_RUN_AT', at); return isPastWeekRun(NOW); };
    expect(pinned('2026-12-09T12:00:00Z')).toBe(true);
    expect(pinned('2026-12-23T22:00:00Z')).toBe(false);
    expect(pinned('2027-01-11T06:00:00Z')).toBe(false);
  });
  it('TTC on Dec 9: held against the live feed, built without it; a feed that had ended by then is still held', () => {
    expect(feedDateRefusal('20261221', '20270102', '20261209')).toMatch(/older than the live data/);
    expect(feedDateRefusal('20261221', null, '20261209')).toBeNull();
    expect(feedDateRefusal('20261118', null, '20261209')).toMatch(/before today/);
  });
  it('lists what live has and the past week lacks, and still holds an ended, empty or duplicate feed', () => {
    const levels = (names: GateFlag['flag'][]) => listLiveDifferences(names.map(n => flag(n))).map(f => f.level);
    expect(levels(['drop', 'line-lost', 'mode-lost', 'headway-shift', 'day-lost'])).toEqual(Array(5).fill('yellow'));
    expect(levels(['expired', 'empty', 'duplicate', 'wrong-place', 'future-start'])).toEqual(Array(5).fill('red'));
    expect(listLiveDifferences([flag('line-lost')])[0].message).toContain('past week');
  });
  it('the rebuild reads both for a past week, and never writes one', () => {
    const src = readFileSync('pipeline/reprocess-derived-artifacts.ts', 'utf8');
    expect(src).toContain('feedDateRefusal(feedExpiry, pastWeek ? null : liveExpiryToCompare(sourceKey, agency),');
    expect(src).toContain('applyOverrides(pastWeek ? listLiveDifferences(sameWeekFlags) : sameWeekFlags, overrides)');
    expect(src).toContain('if (pastWeek && writeToR2) throw');
  });
});
