import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ATLAS_INTERNAL_DIR, hitLine, issueChunks, issuesStale, loadChunks, markdownChunks, search, sharedChunks, stem, termsOf } from '../ops/findRule';

// CIV-4412: the plain look-up chats run before asking Ryan or building a copy.
describe('find-rule', () => {
  const rules = markdownChunks('rules', 'docs/product/decisions/rules-frequency.md', '# Rules\n\n- **Every direction must pass**\n  - What: a route\'s value is its worst direction\'s.');
  const log = markdownChunks('decisions', 'docs/product/decisions/2026-12.md', 'Ryan, 2026-12-06: "main shared stretch should be treated as one".');
  const shared = sharedChunks('shared/liveWording.ts', "/** CIV-4234: shown with every slowest-stretches list. */\nexport const LINE_END_NOTE = 'Stretches at the end of a line are left out';");

  it('stems and drops filler words', () => {
    expect(stem('Directions')).toBe('direction');
    expect(termsOf('does every direction must pass?')).toEqual(['every', 'direction', 'must', 'pass']);
  });

  it("finds his exact words with their file and line, the settled rule first", () => {
    const [top] = search([...log, ...rules], 'every direction must pass');
    expect(`${top.file}:${top.line}`).toBe('docs/product/decisions/rules-frequency.md:3');
    expect(hitLine(top)).toContain('Every direction must pass');
  });

  it('matches words in any order and other endings', () => {
    expect(search(log, 'stretches treated as one')[0]?.line).toBe(1);
  });

  it('finds a shared value by the note above it, at its export line', () => {
    const [hit] = search(shared, 'slowest stretches note');
    expect(hit).toMatchObject({ kind: 'shared', file: 'shared/liveWording.ts', line: 2 });
    expect(hit.text).toMatch(/^LINE_END_NOTE:/);
  });

  it('finds nothing when too few of the words are there', () => {
    expect(search(rules, 'night bus timetable colours')).toEqual([]);
  });

  it('refreshes the issue titles when the copy is missing or over a day old', () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    expect(issuesStale(null, now)).toBe(true);
    expect(issuesStale(now - 23 * 3600_000, now)).toBe(false);
    expect(issuesStale(now - 25 * 3600_000, now)).toBe(true);
  });

  it('reads the studies from the Atlas-Internal clone (CIV-4855)', () => {
    const home = mkdtempSync(join(tmpdir(), 'find-rule-home-'));
    const repo = mkdtempSync(join(tmpdir(), 'find-rule-repo-'));
    const dir = join(home, ATLAS_INTERNAL_DIR, 'studies', 'civ-1');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'README.md'), '# Study\n\nThe zebra crossing headway study.\n');
    const [hit] = search(loadChunks(repo, home), 'zebra crossing headway', 8);
    expect(hit.file).toBe(`~/${ATLAS_INTERNAL_DIR}/studies/civ-1/README.md`);
    expect(hit.line).toBe(3);
  });

  it('deletes a damaged copy of the issue titles instead of failing every later run (CIV-6663)', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'find-rule-issues-')), 'github-issues.json');
    expect(issueChunks(file)).toEqual([]);
    writeFileSync(file, '[{"number":1,"title":"A route","state":"OPEN"}]');
    expect(issueChunks(file)).toEqual([{ kind: 'issues', file: '#1', line: 0, text: 'A route (open)' }]);
    writeFileSync(file, '[{"number":1,"title":"A ro');
    expect(issueChunks(file)).toEqual([]);
    expect(existsSync(file)).toBe(false);
  });
});
