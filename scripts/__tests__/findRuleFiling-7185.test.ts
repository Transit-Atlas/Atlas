/**
 * CIV-7185 parts 3, 4 and 6: the search before filing, a rule's scope under it, and the note each run leaves. Fixtures only.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Chunk, filingLines, ruleChunks, runLines } from '../ops/findRule';
import { logRun, usageLogFile } from '../ops/findRuleLog';

const bug = (file: string, text: string): Chunk => ({ kind: file.startsWith('#') ? 'issues' : 'bugs', file, line: 0, text });

describe('find-rule --filing', () => {
  const chunks = [
    bug('CIV-1', 'Stop card counts buses that end there (Zebra Transit 166 to Cresskill) (Todo)'),
    bug('#2', 'Stop card colour is wrong (open)'), bug('#3', 'Route list: Cresskill buses missing (closed)'), bug('#4', 'Uptime check (closed)'),
    { kind: 'rules', file: 'rules.md', line: 1, text: 'Cresskill buses stop card' } as Chunk,
  ];

  it("shows the closest earlier bugs from both trackers for a whole title, a rare shared word first", () => {
    const { lines, results } = filingLines(chunks, 'NJ route 166 to Cresskill: the route card leaves out three evening buses', []);
    expect(results).toBe(2);
    expect(lines.slice(1).map(l => l.split(' ')[0])).toEqual(['CIV-1', '#3']);
  });

  it('never says there is none when a tracker could not be read', () => {
    expect(filingLines(chunks, 'purple elephant', []).lines).toEqual(['No earlier bug shares its words.']);
    const lines = filingLines(chunks, 'purple elephant', ['WARNING: x']).lines;
    expect(lines[0]).toBe('WARNING: x');
    expect(lines[1]).toContain("Couldn't check every tracker");
  });
});

describe("a settled rule's scope", () => {
  const rules = ruleChunks('rules-zebra.md', [
    '# Zebra rules', '',
    '- **Zebra stripes are counted once**', '  - What: each stripe counts once.', '  - Scope: route cards · every agency · all days, all day · not: stop cards', '  - Why: he asked.',
    '- **Zebra manes are brushed**', '  - What: daily.',
  ].join('\n'));

  it('is printed under the rule, or said to be missing', () => {
    expect(runLines(rules, 'zebra stripes counted', 1, null).lines.slice(0, 2)).toEqual([
      'rules-zebra.md:3  [rules]  - **Zebra stripes are counted once**',
      '   Scope: route cards · every agency · all days, all day · not: stop cards',
    ]);
    expect(runLines(rules, 'zebra manes', 1, null).lines[1]).toBe('   Scope: not stated');
  });
});

describe('the note each run leaves', () => {
  it('holds the chat, the words and the count, and never a key', () => {
    const home = mkdtempSync(join(tmpdir(), 'find-rule-log-'));
    const at = { repo: '/x/Atlas-worktrees/data', home, now: new Date('2026-12-25T03:00:00Z'), session: 'abcdef0123456' };
    logRun({ mode: 'search', words: 'zebra stripes', results: 3, failed: false }, at);
    logRun({ mode: 'filing', words: 'why does lin_api_FAKE_TEST_KEY_0000 fail', results: 0, failed: true }, at);
    const text = readFileSync(usageLogFile(home), 'utf8');
    expect(text.trim().split('\n').map(l => JSON.parse(l))).toEqual([
      { at: '2026-12-25T03:00:00.000Z', chat: 'data', session: 'abcdef01', mode: 'search', words: 'zebra stripes', results: 3, failed: false },
      { at: '2026-12-25T03:00:00.000Z', chat: 'data', session: 'abcdef01', mode: 'filing', words: 'why does [left out] fail', results: 0, failed: true },
    ]);
    expect(text).not.toContain('FAKE_TEST_KEY');
  });
});
