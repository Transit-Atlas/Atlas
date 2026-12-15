import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks, stripComments } from '../../shared/__tests__/onlyShrinks';

// CIV-3947 (refactor P13-b, CIV-3534): a time of day's name comes from PERIOD_LABELS (shared/rules/periods.ts) or
// PERIOD_WORD / PERIOD_IN_SENTENCE (shared/periodWords.ts). A period key paired with a hand-typed name ("amPeak: 'AM
// peak'", "['midday', 'midday']") is a copy that can drift; today's copies are a per-file baseline that only shrinks.
const SOURCES = new Set(['shared/rules/periods.ts', 'shared/periodWords.ts', 'mcp/allDayLabel.ts']);
// The MCP's test questions are what a person types, not labels Atlas prints.
const USER_TYPED = /^mcp\/[^/]+\.mjs$/;
const FILES = execSync('git ls-files src shared pipeline mcp scripts local-api api workers', { encoding: 'utf8' })
  .split('\n')
  .filter(f => /\.(ts|tsx|mts|mjs)$/.test(f) && !/__tests__\/|\.test\.|\.spec\.|\.d\.ts$/.test(f))
  .filter(f => !SOURCES.has(f) && !USER_TYPED.test(f));

const KEY = String.raw`\b(amPeak|midday|pmPeak|evening|late|overnight)\b`;
const NAME = String.raw`(AM [Pp]eak|PM [Pp]eak|[Mm]idday|[Ee]vening|[Ll]ate(?: night)?|[Oo]vernight)`;
const PERIOD_NAME_COPY = new RegExp(String.raw`${KEY}['"]?\s*[:,]\s*['"\`]${NAME}['"\`]`, 'g');
// A bare key in quotes ("midday: 'midday'", a list of keys) reads as a key, not a name: only a name no key is spelled like
// ("AM peak", "Midday", "Late night") counts.
const KEYS = new Set(['amPeak', 'midday', 'pmPeak', 'evening', 'late', 'overnight']);
// The whole day's name is ALL_DAY_LABEL (mcp/allDayLabel.ts; scripts only, the map has no All day option): a typed "All day" in code, quoted or inside a template, is a copy.
const ALL_DAY_COPY = /All day\b/g;
const copiesIn = (text: string) =>
  [...text.matchAll(PERIOD_NAME_COPY)].filter(m => !KEYS.has(m[2])).length + (text.match(ALL_DAY_COPY)?.length ?? 0);

describe('period names come from one list (CIV-3947)', () => {
  it('catches a key paired with a hand-typed name', () => {
    const slips = [
      "const W = { amPeak: 'AM peak', midday: 'midday' };",
      "const PERIODS = [['amPeak', 'AM peak'], ['evening', 'evening']];",
      'const B = { pmPeak: "PM Peak" };',
    ];
    expect(slips.map(copiesIn)).toEqual([1, 1, 1]);
    expect(copiesIn("const W = { amPeak: 'AM peak', late: 'Late night' };")).toBe(2);
    expect(copiesIn("period === 'midday' ? x : y")).toBe(0);
    expect(copiesIn("const KEYS = ['amPeak', 'midday', 'pmPeak', 'evening'];")).toBe(0);
    expect(copiesIn("const L = k === 'all' ? 'All day' : x;")).toBe(1);
    expect(copiesIn('throw new Error(`one of: All day, ${x}`);')).toBe(1);
    expect(copiesIn("const D = [['all', 'All days']];")).toBe(0);
  });

  it('hand-typed period names per file only shrink', () => {
    expect(FILES.length).toBeGreaterThan(500);
    const found: Record<string, number> = {};
    for (const f of FILES) {
      const n = copiesIn(stripComments(readFileSync(f, 'utf8')));
      if (n) found[f] = n;
    }
    expectOnlyShrinks('periodWordCopies', found, { about: 'CIV-3947: a period key paired with a hand-typed period name, per file, outside shared/rules/periods.ts and shared/periodWords.ts (tests and the MCP\'s typed test questions excluded). Import PERIOD_LABELS, PERIOD_WORD, PERIOD_IN_SENTENCE or ALL_DAY_LABEL instead; a new copy fails.' });
  });
  // CIV-5848: MCP-facing source names no part of the day outside the six labels ("morning rush", "early morning" read
  // as periods the schedules never use) and never re-cases a label by hand (PERIOD_WORD is the in-sentence name). The
  // generated methods doc is left out: its "rush hour" is the Part-time pattern's own wording, not a period name.
  it('keeps invented period names and hand-cased labels out of the MCP source', () => {
    const hits = FILES.filter(f => f.startsWith('mcp/') && !f.endsWith('.generated.ts')).flatMap(f =>
      stripComments(readFileSync(f, 'utf8')).split('\n')
        .filter(line => /morning rush|rush hour|early morning|PERIOD_LABELS\[[^\]]+\]\.replace\(/i.test(line))
        .map(line => `${f}: ${line.trim()}`));
    expect(hits).toEqual([]);
  });
});
