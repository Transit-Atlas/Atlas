/**
 * CIV-5841: the past-decision check finds the two near-repeats that reached Ryan though already settled (CIV-4977, the
 * MCP page's name; CIV-5239, buses needed at recorded running times), on chunks shaped like find-rule's sources.
 */
import { describe, expect, it } from 'vitest';
import type { Chunk } from '../ops/findRule';
import { checkComment, checkQueries, settledHits } from '../ops/decisionCheck';

const chunks: Chunk[] = [
  { kind: 'linear', file: '~/.cache/atlas-find-rule/linear-answers.md', line: 318, text: '- CIV-4977 (2026-12-10, Rename the MCP product page to "MCP"): Ryan, 2026-12-10: "pls rename http://localhost:5182/products/mcp to just MCP".' },
  { kind: 'linear', file: '~/.cache/atlas-find-rule/linear-answers.md', line: 161, text: '- CIV-5239 (2026-12-12, Buses needed at recorded running times): Ryan, 2026-12-12 (through Questions): "I have absolutely no clue", then picked 1: Strategy and Product decide.' },
  { kind: 'docs', file: 'studies/2026-12-12-civ-5228-planner-roleplay.md', line: 97, text: '7. **Buses needed at recorded running times**, so a planner can see whether added cars would be enough.' },
  { kind: 'decisions', file: 'decisions/2026-12.md', line: 12, text: '### 2026-12-14 — History hides Winnipeg 18 Sep 2012 PM peak (CIV-5448)' },
];

describe('past-decision check (CIV-5841)', () => {
  it('searches the title, each option and the linked titles', () => {
    const q = checkQueries({ identifier: 'CIV-1', title: 'Decide: rename the MCP page', description: 'Options:\n1) Call it "Atlas MCP" everywhere\n2. Keep "Atlas Studio MCP"\nNot an option line', linkedTitles: ['Rename the MCP product page to "MCP"'] });
    expect(q).toEqual(['rename the MCP page', 'Call it "Atlas MCP" everywhere', 'Keep "Atlas Studio MCP"', 'Rename the MCP product page to "MCP"']);
  });
  it('finds the MCP page answer (CIV-4977) for a new item asking the same', () => {
    const hits = settledHits(chunks, { identifier: 'CIV-9001', title: 'Should the MCP product page be renamed to MCP?', description: '', linkedTitles: [] });
    expect(hits[0]?.line).toBe(318);
  });
  it('finds the buses-needed pick (CIV-5239), and leaves out a study that settles nothing', () => {
    const hits = settledHits(chunks, { identifier: 'CIV-9002', title: 'Buses needed: use recorded running times?', description: '', linkedTitles: [] });
    expect(hits.map(h => h.line)).toEqual([161]);
  });
  it('the comment names the item an answer is on, or says nothing matched', () => {
    const item = { identifier: 'CIV-9002', title: 'Buses needed at recorded running times', description: '', linkedTitles: [] };
    expect(checkComment(item, settledHits(chunks, item))).toContain('- CIV-5239 linear-answers.md:161 [linear]');
    expect(checkComment({ ...item, title: 'Colour of the night owl icon' }, [])).toContain('No settled rule, decision or recorded answer matches');
  });
});

describe('CIV-5841: the hourly check posts once per item, and stays off until its key exists', () => {
  it('a posted check is recognised, so the next hour skips the item', async () => {
    const { POSTED_MARK, alreadyChecked, checkComment } = await import('../ops/decisionCheck');
    const comment = checkComment({ identifier: 'CIV-1', title: 'x', description: '', linkedTitles: [] }, []);
    expect(comment.startsWith(POSTED_MARK)).toBe(true);
    expect(alreadyChecked(['other', `  ${comment}`])).toBe(true);
    expect(alreadyChecked(['Mentions **Past-decision check (CIV-5841, find-rule)** in passing'])).toBe(false);
  });

  it('the workflow runs from the Cloudflare cron, skips without the key and posts only when switched on', async () => {
    const { readFileSync } = await import('node:fs');
    const wf = readFileSync('.github/workflows/decision-check.yml', 'utf8');
    expect(wf).not.toMatch(/^\s*schedule:/m);
    expect(wf).toContain('secrets.LINEAR_API_KEY_DECISION_CHECK');
    expect(wf).toContain('DECISION_CHECK_POST: ${{ vars.DECISION_CHECK_POST }}');
    expect(wf).toContain('decision-check -- --waiting --post');
    const { TIMED_JOBS } = await import('../../workers/daily-deploy-cron/src/timedJobs');
    expect(TIMED_JOBS.find(j => j.workflow === 'decision-check.yml')?.hours).toHaveLength(24);
    const cli = readFileSync('scripts/ops/decision-check.ts', 'utf8');
    expect(cli).toContain("process.env.DECISION_CHECK_POST === 'on'");
  });
});
