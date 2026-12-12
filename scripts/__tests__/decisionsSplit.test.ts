/**
 * CIV-3790 split DECISIONS.md into an index plus docs/product/decisions/ (monthly logs and one rules file per topic).
 * A commit from a stale tree (e0a681e41, CIV-3783) deleted the folder and put the old 1,366-line file back. This fails
 * if the folder goes missing or the index grows back into the whole log.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { atlasInternalForTests, atlasInternalPath } from '../lib/atlasInternal';

// CIV-4572: DECISIONS lives in Atlas-Internal, at the same paths.
const DIR = atlasInternalPath('docs/product/decisions');
const INDEX = atlasInternalPath('docs/product/DECISIONS.md');
const present = atlasInternalForTests('DECISIONS stays split');
/** The index lists topics and months; well over this means the log came back into it. */
const INDEX_MAX_LINES = 200;

describe.runIf(present)('DECISIONS stays split (CIV-3790)', () => {
  it('keeps the decisions folder with its monthly logs and topic rules', () => {
    expect(existsSync(DIR)).toBe(true);
    const files = readdirSync(DIR);
    expect(files.filter(f => /^\d{4}-\d{2}\.md$/.test(f)).length).toBeGreaterThan(0);
    expect(files.filter(f => /^rules-.+\.md$/.test(f)).length).toBeGreaterThan(0);
  });

  it(`keeps DECISIONS.md an index, under ${INDEX_MAX_LINES} lines, with no decision log in it`, () => {
    const text = readFileSync(INDEX, 'utf8');
    expect(text.split('\n').length).toBeLessThan(INDEX_MAX_LINES);
    expect(text).not.toMatch(/^## Decision log/m);
  });

  // CIV-4424: the month logs merge with git's union driver (.gitattributes), so two branches that each add an entry at
  // the top both land instead of conflicting. The union can't order them or notice a line kept twice; this does. Logs
  // from December 2026 on (the older ones were written before this check and are left as logged).
  it('merges the month logs with the union driver', () => {
    expect(readFileSync(atlasInternalPath('.gitattributes'), 'utf8')).toMatch(/^docs\/product\/decisions\/\[0-9\]\[0-9\]\[0-9\]\[0-9\]-\[0-9\]\[0-9\]\.md merge=union$/m);
  });

  it('keeps each month log newest first, in its own month, with no entry twice', () => {
    for (const file of readdirSync(DIR).filter(f => /^\d{4}-\d{2}\.md$/.test(f) && f >= '2026-12.md')) {
      const month = file.slice(0, 7);
      const heads = readFileSync(`${DIR}/${file}`, 'utf8').split('\n').filter(l => l.startsWith('### '));
      const dates = heads.map(h => h.match(/^### (\d{4}-\d{2}-\d{2})\b/)?.[1] ?? `no date: ${h}`);
      for (const d of dates) expect(d.slice(0, 7), `${file}: ${d}`).toBe(month);
      expect(dates, `${file}: entries must run newest first; move the newer entry above the older one`).toEqual([...dates].sort().reverse());
      expect(heads.filter((h, i) => heads.indexOf(h) !== i), `${file}: an entry appears twice (a union merge kept both copies)`).toEqual([]);
    }
  });

  it('links every rules file it names to a file that exists', () => {
    const text = readFileSync(INDEX, 'utf8');
    const linked = [...text.matchAll(/\]\((decisions\/[^)#]+\.md)/g)].map(m => m[1]);
    expect(linked.length).toBeGreaterThan(0);
    for (const path of linked) expect(existsSync(atlasInternalPath('docs/product', path)), path).toBe(true);
  });
});
