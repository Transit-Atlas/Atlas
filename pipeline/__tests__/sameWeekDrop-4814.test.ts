import { describe, expect, it } from 'vitest';
import { acceptRecordedSameWeek, acceptSameWeekDrop, dropIsDayCountsOnly } from '../releaseDiffChecks';
import { outputDropRefusal, type ArtifactCounts } from '../archiveSelection';
import type { GateFlag } from '../releaseDiffRules';

// CIV-4814: GO Transit's live output read a Sunday with one-off replacement buses (2104 departures); the new feed read a
// later week (1669). The Nov 27 feed read on that same week gives 1643: no service lost.
const counts = (sunday: number, extra: Partial<ArtifactCounts> = {}): ArtifactCounts => ({
  stops: 300, stopPoints: 600, routes: 40, lines: 60, stopsServed: { Weekday: 290, Saturday: 280, Sunday: 280 },
  departures: { Weekday: 2300, Saturday: 2000, Sunday: sunday }, ...extra,
});
const liveOnItsWeek = counts(2104);
const next = counts(1669);
const redDrop = (): GateFlag[] => [{ slug: 'go', flag: 'drop', level: 'red', message: outputDropRefusal(liveOnItsWeek, next)! }];
const same = (sunday: number) => ({ feed: 'gtfs/archive/go/20270101-old.zip', weekStart: '20261207', counts: counts(sunday) });

describe('the drop guard reads the live feed on the new week before refusing a day-count drop (CIV-4814)', () => {
  it('GO: the live feed read on the same week has no drop, so the drop is yellow, named', () => {
    expect(dropIsDayCountsOnly(liveOnItsWeek, next)).toBe(true);
    const [f] = acceptSameWeekDrop(redDrop(), 'go', same(1643), next);
    expect(f.level).toBe('yellow');
    expect(f.message).toContain('same week (from 20261207');
  });
  it('a real cut on the same week stays red', () => {
    const cut = counts(1200);
    const flags: GateFlag[] = [{ slug: 'go', flag: 'drop', level: 'red', message: outputDropRefusal(liveOnItsWeek, cut)! }];
    const [f] = acceptSameWeekDrop(flags, 'go', same(1643), cut);
    expect(f.level).toBe('red');
    expect(f.message).toContain('drops too');
  });
  it('a drop in stops or lines is never answered by the week', () => {
    expect(dropIsDayCountsOnly(liveOnItsWeek, counts(1669, { lines: 30 }))).toBe(false);
  });
  it('publish applies a recorded reading only to the output it was made for', () => {
    const agency = { slug: 'go', sameWeekDrop: { ...same(1643), forCounts: next } };
    expect(acceptRecordedSameWeek(redDrop(), [agency], () => next)[0].level).toBe('yellow');
    expect(acceptRecordedSameWeek(redDrop(), [agency], () => counts(1500))[0].level).toBe('red');
  });
});
