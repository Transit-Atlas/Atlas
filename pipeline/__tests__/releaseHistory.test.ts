import { describe, expect, it } from 'vitest';
import { previousReleaseId } from '../../scripts/records/change-record';
import { appendReleaseHistory, markWentBackPast, parseReleaseHistory, releaseHistoryFromText } from '../../shared/releaseHistory';

const a = { releaseId: 'release-a', generatedAt: '2026-10-01T00:00:00.000Z' };
const b = { releaseId: 'release-b', generatedAt: '2026-10-12T00:00:00.000Z' };

describe('release history', () => {
  it('creates the history when none exists', () => {
    expect(appendReleaseHistory(null, a)).toEqual([a]);
  });

  it('appends in date order and de-duplicates by releaseId', () => {
    expect(appendReleaseHistory([b], a)).toEqual([a, b]);
    expect(appendReleaseHistory([a, b], { ...b, generatedAt: '2030-01-01T00:00:00Z' })).toEqual([a, b]);
  });

  it('reads the file for a script that writes or deletes by it: missing is empty, damaged throws (CIV-7815)', () => {
    expect(releaseHistoryFromText(null)).toEqual([]);
    expect(releaseHistoryFromText(JSON.stringify([a, b]))).toEqual([a, b]);
    for (const text of ['', 'not json', '{}', JSON.stringify([a, { releaseId: 'c' }])]) expect(() => releaseHistoryFromText(text)).toThrow();
  });

  it('marks the releases newer than the one being replaced, and keeps the mark (CIV-7822)', () => {
    const c = { releaseId: 'release-c', generatedAt: '2026-10-20T00:00:00.000Z' }, d = { releaseId: 'release-d', generatedAt: '2026-10-21T00:00:00.000Z' };
    const marked = markWentBackPast([a, b, c], 'release-a', 'release-c');
    expect(marked).toEqual([a, { ...b, wentBackPast: true }, c]);
    expect(markWentBackPast(appendReleaseHistory(marked, d), 'release-c', 'release-d')).toEqual([a, { ...b, wentBackPast: true }, c, d]);
    expect(markWentBackPast(marked, 'release-c', 'release-b')).toEqual([a, b, c]); // published again
    // Back to b after c: b was live until d, so it is a way back again, and c is the one gone back past.
    expect(markWentBackPast(appendReleaseHistory(marked, d), 'release-b', 'release-d')).toEqual([a, b, { ...c, wentBackPast: true }, d]);
    expect(markWentBackPast([a, b], undefined, 'release-b')).toEqual([a, b]);
  });

  it('compares a release with the one it replaced, not one Atlas had gone back past (CIV-7822)', () => {
    const c = { releaseId: 'release-c', generatedAt: '2026-10-20T00:00:00.000Z' };
    expect(previousReleaseId([a, b, c], 'release-c')).toBe('release-b');
    expect(previousReleaseId([a, { ...b, wentBackPast: true }, c], 'release-c')).toBe('release-a');
    expect(previousReleaseId([a, { ...b, wentBackPast: true }], 'release-b')).toBe('release-a');
    expect(previousReleaseId([a, b], 'release-new')).toBe('release-b');
  });

  it('ignores malformed entries and non-array files', () => {
    expect(parseReleaseHistory({ nope: true })).toEqual([]);
    expect(parseReleaseHistory([a, { releaseId: '', generatedAt: a.generatedAt }, { releaseId: 'c' }, 7])).toEqual([a]);
    expect(appendReleaseHistory('garbage', { releaseId: 'x' })).toEqual([]);
  });
});
