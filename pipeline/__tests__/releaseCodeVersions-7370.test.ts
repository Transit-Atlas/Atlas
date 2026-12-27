import { describe, expect, it } from 'vitest';
import { buildStamp } from '../agencyFeeds';
import { agenciesByCode, builtCommitOf, codeVersionLines, noFileLine } from '../releaseCodeVersions';

describe('how old each agency\'s file in a release is (CIV-7370)', () => {
  it('reads the commit an agency file was built from, and none from a file that names none', () => {
    const file = { type: 'FeatureCollection', ...buildStamp({ GITHUB_SHA: 'abc123', GITHUB_RUN_ID: '9' }, () => null, { feed: 'f1', supplementalFeeds: ['f2'] }), features: [] };
    expect(builtCommitOf(JSON.stringify(file))).toBe('abc123');
    expect(builtCommitOf('{"type":"FeatureCollection","atlasSchemaVersion":2,"features":[')).toBeNull();
    expect(builtCommitOf('{"builtFrom":{"feed":"f1"},"features":[')).toBeNull();
  });

  it('counts every file once, newest code first, with files that name none last', () => {
    const dates: Record<string, string> = { old: '2026-12-13T10:00:00-05:00', new: '2026-12-21T10:00:00-05:00' };
    const commits = ['old', null, 'new', 'lost', 'new', null, null];
    const rows = agenciesByCode(commits, commit => dates[commit] ?? null);
    expect(rows).toEqual([
      { commit: 'new', date: dates.new, agencies: 2 },
      { commit: 'old', date: dates.old, agencies: 1 },
      { commit: 'lost', date: null, agencies: 1 },
      { commit: null, date: null, agencies: 3 },
    ]);
    expect(rows.reduce((sum, row) => sum + row.agencies, 0)).toBe(commits.length);
    expect(codeVersionLines(rows)).toEqual([
      '2 agencies built by new (2026-12-21)',
      '1 agency built by old (2026-12-13)',
      '1 agency built by lost (date not known)',
      '3 agencies built by unknown (the file names no version)',
    ]);
  });

  it('names the agencies with no file, and says nothing where every file is there', () => {
    expect(noFileLine([])).toEqual([]);
    expect(noFileLine(['b', 'a'])).toEqual(['2 agencies have no route file in the release, so not counted: a, b']);
  });
});
