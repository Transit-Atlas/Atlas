import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6341: CHANGELOG.md merges with git's union driver (.gitattributes), so a branch made before the Unreleased list was
// sorted brings the old flat entries back when it merges: on 2026-12-19 the 342 sorted entries grew back to 1,049, with
// 100 exact repeats, 22 '-- ' lines and older wordings beside the newer. A merge that does that fails here; keep main's
// Unreleased and add only the branch's own new entry.
function unreleased(): string[] {
  const text = readFileSync(resolve(__dirname, '../../CHANGELOG.md'), 'utf8');
  const start = text.indexOf('## [Unreleased]');
  const end = text.indexOf('\n## [', start + 1);
  return text.slice(start, end).split('\n').slice(1).filter(line => line.trim() && !line.startsWith('### '));
}

const lead = (line: string) =>
  (line.match(/^- \*\*(.+?)\*\*/)?.[1] ?? line)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/[\s.]+$/, '')
    .toLowerCase();

describe('the Unreleased changelog (CIV-6341)', () => {
  it('has only "- **Lead**: ..." entries, none doubled by a merge', () => {
    expect(unreleased().filter(line => !line.startsWith('- **'))).toEqual([]);
  });

  it('has each entry once, with no older wording of it beside the newer', () => {
    const seen = new Map<string, number>();
    for (const line of unreleased()) seen.set(lead(line), (seen.get(lead(line)) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1).map(([k]) => k)).toEqual([]);
  });
});
