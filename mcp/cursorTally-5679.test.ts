import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTally } from './testTally';
import { MCP_APP_LABELS } from '../shared/mcpAppLabels';
import { TALLY_APP_LABELS } from '../shared/mcpTestTally';

// CIV-5679: Cursor CLI rounds (run-cursor-round.py) were read as no app, so the CIV-5562 round (41 of 60) wasn't counted.
describe('Cursor rounds in the test tally (CIV-5679)', () => {
  it('counts a Cursor round file as Cursor, with its grades', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-cursor-'));
    const name = '2026-12-14-civ-5562-cursor-auto-1';
    // The runner's own format: one line per question, numbered in q, as run-round.py writes.
    writeFileSync(join(dir, `${name}.jsonl`), ['How often does the 29 run?', 'Is the 504 late?', 'Which routes run all night?']
      .map((question, i) => JSON.stringify({ q: i + 1, question, app: 'cursor', tools: [], answer: '' })).join('\n') + '\n');
    writeFileSync(join(dir, `${name}.meta.json`), JSON.stringify({ client: 'cursor-agent auto', serverVersion: '0.33.8', model: 'auto' }));
    writeFileSync(join(dir, `${name}.ids.json`), JSON.stringify(['F1', 'L1', 'N1']));
    writeFileSync(join(dir, `${name}.scores.json`), JSON.stringify({ 1: 'pass', 2: 'fail', 3: 'pass' }));
    const t = buildTally(dir, '');
    expect(t.notCounted).toEqual([]);
    expect(t.apps.find(a => a.app === 'Cursor')).toMatchObject({ questions: 3, scored: 3, passed: 2, failed: 1 });
  });

  it("labels Cursor rounds with the call log's Cursor label", () => {
    expect(TALLY_APP_LABELS.Cursor).toBe(MCP_APP_LABELS.cursorCli);
  });
});
