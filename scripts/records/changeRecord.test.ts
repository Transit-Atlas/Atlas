import { describe, expect, it } from 'vitest';
import { summarizeArtifact } from '../../pipeline/releaseDiffSummary.js';
import { buildChangeRecord, feedIdentity, type AgencyInput, type ReleaseRef } from './changeRecord.js';

/** A one-direction weekday line: short name, long name, where it runs, its tier and first/last trip (minutes). */
function line(short: string, long: string, ends: [[number, number], [number, number]], tier = '30', span: [number, number] = [360, 1380]) {
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [ends[0], ends[1]] },
    properties: { routeId: `id-${short}`, routeShortName: short, routeLongName: long, day: 'Weekday', directionId: 0, tier, headway: Number(tier), tripStartFirst: span[0], tripStartLast: span[1] },
  };
}
const summary = (...features: ReturnType<typeof line>[]) => summarizeArtifact(JSON.stringify({ type: 'FeatureCollection', features }), null);
const empty = summarizeArtifact('{"features":[]}', null);
const A: [[number, number], [number, number]] = [[-79.4, 43.7], [-79.3, 43.7]];
const B: [[number, number], [number, number]] = [[-79.4, 43.8], [-79.3, 43.8]];
const C: [[number, number], [number, number]] = [[-79.5, 43.6], [-79.2, 43.6]];
const D: [[number, number], [number, number]] = [[-79.6, 43.9], [-79.1, 43.9]];
const E: [[number, number], [number, number]] = [[-79.7, 43.5], [-79.0, 43.5]];

const from: ReleaseRef = { id: 'release-old', generatedAt: '2026-12-13T18:10:00Z', codeVersion: 'aaa' };
const to: ReleaseRef = { id: 'release-new', generatedAt: '2026-12-14T01:30:00Z', codeVersion: 'bbb' };

describe('buildChangeRecord (CIV-5570)', () => {
  // Agency "north" got a new feed: line 2 gone, line 5 new, 3 renamed to 3X (same name, same ends: unchanged), line 1's tier 30 -> 10.
  const north: AgencyInput = {
    slug: 'north',
    before: summary(line('1', 'Main', A, '30'), line('2', 'Second Street', B), line('3', '3 - Lakeshore', C), line('4', 'Fourth', D)),
    after: summary(line('1', 'Main', A, '10'), line('3X', '3X - Lakeshore', C), line('4', 'Fourth', D), line('5', 'Fifth', E)),
    feedBefore: 'k1|v1',
    feedAfter: 'k2|v2',
  };
  // Agency "south": same feed, but one line's shape moved after an Atlas fix.
  const south: AgencyInput = {
    slug: 'south',
    before: summary(line('9', 'Ninth', A)),
    after: summary(line('9', 'Ninth', [[-79.4, 43.7], [-79.2, 43.75]])),
    feedBefore: 'k9|v9',
    feedAfter: 'k9|v9',
  };
  const same: AgencyInput = { slug: 'same', before: summary(line('7', 'Seventh', B)), after: summary(line('7', 'Seventh', B)), feedBefore: 'x|y', feedAfter: 'x|y' };
  const record = buildChangeRecord(from, to, '2026-12-14T01:31:00Z', [north, south, same], empty);
  const byslug = Object.fromEntries(record.agencies.map(a => [a.slug, a]));

  it('lists only agencies whose published content changed, with the two releases and the time', () => {
    expect(record.agencies.map(a => a.slug)).toEqual(['north', 'south']);
    expect(record.releases).toEqual({ from, to });
    expect(record.at).toBe('2026-12-14T01:31:00Z');
  });

  it('counts an added line, a removed line and a rename that stays unchanged', () => {
    expect(byslug.north).toMatchObject({ added: 1, removed: 1, renamed: 1, lines: { before: 4, after: 4 } });
  });

  it('counts a tier change as a changed line, not the rename or the untouched line', () => {
    expect(byslug.north.changed).toEqual({ total: 1, tier: 1, span: 0, shape: 0 });
  });

  it('marks a new feed as a schedule change and an unchanged feed as an Atlas fix', () => {
    expect(byslug.north.feedChanged).toBe(true);
    expect(byslug.south.feedChanged).toBe(false);
    expect(byslug.south).toMatchObject({ added: 0, removed: 0, changed: { total: 1, shape: 1 } });
  });

  it('totals the lines, the net and the cause split', () => {
    expect(record.totals).toMatchObject({
      agenciesChecked: 3, agenciesChanged: 2, scheduleChanges: 1, atlasFixes: 1, unknownCause: 0,
      added: 1, removed: 1, renamed: 1, changed: 2, net: 0, linesBefore: 6, linesAfter: 6,
    });
  });

  it('reads an agency only the new release has as all added, and an unknown feed as unknown', () => {
    const fresh: AgencyInput = { slug: 'fresh', before: null, after: summary(line('1', 'One', A), line('2', 'Two', B)), feedBefore: null, feedAfter: null };
    const r = buildChangeRecord(from, to, '2026-12-14T01:31:00Z', [fresh], empty);
    expect(r.agencies[0]).toMatchObject({ added: 2, removed: 0, feedChanged: null });
    expect(r.totals).toMatchObject({ net: 2, unknownCause: 1 });
  });

  it('counts a span shift of an hour or more as a changed line', () => {
    const shifted: AgencyInput = { slug: 'span', before: summary(line('1', 'One', A, '30', [360, 1380])), after: summary(line('1', 'One', A, '30', [450, 1380])), feedBefore: 'a|b', feedAfter: 'c|d' };
    expect(buildChangeRecord(from, to, 'x', [shifted], empty).agencies[0].changed).toEqual({ total: 1, tier: 0, span: 1, shape: 0 });
  });

  it('reads a missing feed key as an unknown cause, never an Atlas fix', () => {
    const unknown: AgencyInput = { slug: 'old', before: summary(line('1', 'One', A)), after: summary(line('1', 'One', A, '10')), feedBefore: feedIdentity({}), feedAfter: feedIdentity({ builtFrom: { commit: 'c', feed: 'k2' } }) };
    expect(buildChangeRecord(from, to, 'x', [unknown], empty).agencies[0].feedChanged).toBeNull();
  });
});

describe('feedIdentity (CIV-5570)', () => {
  it('is the main zip key plus each supplemental key, and null without a main key', () => {
    expect(feedIdentity({ builtFrom: { commit: 'c', feed: 'aa' } })).toBe('aa');
    expect(feedIdentity({ builtFrom: { commit: 'c', feed: 'aa', supplementalFeeds: ['bb', 'cc'] } })).toBe('aa+bb+cc');
    expect(feedIdentity({ builtFrom: { commit: 'c' } })).toBeNull();
    expect(feedIdentity({})).toBeNull();
  });

  it('same key is an Atlas fix, a different key is a schedule change', () => {
    const lines = (tier: string) => summary(line('1', 'One', A, tier));
    const record = buildChangeRecord(from, to, 'x', [
      { slug: 'same', before: lines('30'), after: lines('10'), feedBefore: feedIdentity({ builtFrom: { feed: 'k1' } }), feedAfter: feedIdentity({ builtFrom: { feed: 'k1' } }) },
      { slug: 'new', before: lines('30'), after: lines('10'), feedBefore: feedIdentity({ builtFrom: { feed: 'k1' } }), feedAfter: feedIdentity({ builtFrom: { feed: 'k2' } }) },
    ], empty);
    expect(Object.fromEntries(record.agencies.map(a => [a.slug, a.feedChanged]))).toEqual({ same: false, new: true });
  });
});
