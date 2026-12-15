import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { barOf, buildTally, canonicalModel, modelOf, readLogTallies, readLogUngraded, roundOf } from './testTally';
import { API_ROUND_CLIENT, MCP_APP_NAMING_BAR, MCP_TEST_TALLY, TALLY_HARNESS_APPS } from '../shared/mcpTestTally';

const lines = (rows: unknown[]) => rows.map(r => JSON.stringify(r)).join('\n') + '\n';

function reports() {
  const dir = mkdtempSync(join(tmpdir(), 'tally-'));
  // A Claude Code round with a summary and a filled-in scores file.
  writeFileSync(join(dir, '2026-12-07-x-claude-locked.jsonl'), lines([{ type: 'result' }, { type: 'result' }, { type: 'result' }]));
  writeFileSync(join(dir, '2026-12-07-x-claude-locked-summary.json'), JSON.stringify([{ n: 1 }, { n: 2 }, { n: 3 }]));
  writeFileSync(join(dir, '2026-12-07-x-claude-locked.meta.json'), JSON.stringify({ client: 'claude-code sonnet locked' }));
  writeFileSync(join(dir, '2026-12-07-x-claude-locked.scores.json'), JSON.stringify({ 1: 'pass', 2: 'fail', 3: null }));
  // A Gemini round from run-agy.py with no scores file.
  writeFileSync(join(dir, '2026-12-01-y.jsonl'), lines([{ q: 1, question: 'a', reply: {} }, { q: 2, question: 'b', reply: {} }]));
  writeFileSync(join(dir, '2026-12-01-y.meta.json'), JSON.stringify({ client: 'agy gemini-3.8-flash-high' }));
  // Hand-made tool calls: no question asked.
  writeFileSync(join(dir, '2026-12-01-calls.jsonl'), lines([{ jsonrpc: '2.0', method: 'tools/call' }]));
  // A round kept as one chat per question, and its void first run.
  mkdirSync(join(dir, '2026-11-28-z-locked'));
  writeFileSync(join(dir, '2026-11-28-z-locked', 'A1.jsonl'), lines([{ type: 'result' }]));
  writeFileSync(join(dir, '2026-11-28-z-locked', 'A2.jsonl'), lines([{ type: 'result' }]));
  mkdirSync(join(dir, '2026-11-28-z-locked-void'));
  writeFileSync(join(dir, '2026-11-28-z-locked-void', 'A1.jsonl'), lines([{ type: 'result' }]));
  return dir;
}

const LOG = [
  '## 2026-11-28: a round (0.32.0), Claude locked, Mac',
  '- **Regression questions, 1 of 2 passed.**',
  '## 2026-11-18: 0.7.0, Claude both ways',
  'The figure check passed 34 of 34 on the same code.',
  '## 2026-12-07: a later round, Claude',
  '- 3 of 3 passed',
].join('\n');

describe('MCP test tally (CIV-4221)', () => {
  it('counts every question asked, and passes and fails only where they were recorded', () => {
    const t = buildTally(reports(), LOG);
    const claude = t.apps.find(a => a.app === 'Claude Code')!;
    expect(claude).toEqual({ app: 'Claude Code', rounds: 2, questions: 5, scored: 4, passed: 2, failed: 2, lastRound: '2026-12-07', bankGraded: 0, bankRight: 0, meetsBar: false });
    expect(t.apps.find(a => a.app === 'Gemini')).toEqual({ app: 'Gemini', rounds: 1, questions: 2, scored: 0, passed: 0, failed: 0, lastRound: '2026-12-01', bankGraded: 0, bankRight: 0, meetsBar: false });
    expect(t.notCounted.map(n => n.file).sort()).toEqual(['2026-11-28-z-locked-void', '2026-12-01-calls.jsonl']);
  });

  it('reads a test-log tally only from before scores files, never a figure check', () => {
    expect(readLogTallies(LOG)).toEqual([{ date: '2026-11-28', app: 'Claude Code', passed: 1, failed: 1 }]);
  });

  it('the saved tally adds up', () => {
    for (const a of MCP_TEST_TALLY.apps) {
      expect(a.scored).toBe(a.passed + a.failed);
      expect(a.scored).toBeLessThanOrEqual(a.questions);
      const days = MCP_TEST_TALLY.days.filter(d => d.app === a.app);
      expect(days.reduce((n, d) => n + d.questions, 0)).toBe(a.questions);
      // The Scored column (CIV-4221) is the days' scored questions added up, never a separate count.
      expect(days.reduce((n, d) => n + d.scored, 0)).toBe(a.scored);
    }
  });

  it('counts each bank question once per Atlas Studio version, the later grade winning (CIV-3199)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-bank-'));
    const round = (name: string, version: string | null, ids: string[], scores: Record<string, string | null>) => {
      writeFileSync(join(dir, `${name}.jsonl`), lines(ids.map(() => ({ type: 'result' }))));
      writeFileSync(join(dir, `${name}.meta.json`), JSON.stringify({ client: 'codex', serverVersion: version }));
      writeFileSync(join(dir, `${name}.ids.json`), JSON.stringify(ids));
      writeFileSync(join(dir, `${name}.scores.json`), JSON.stringify(scores));
    };
    round('2026-12-08-a', '0.34.0', ['F1', 'F2', 'P1'], { 1: 'pass', 2: 'fail', 3: null });
    round('2026-12-09-b', '0.34.0', ['F2', 'C1'], { 1: 'pass', 2: 'pass' }); // F2 again on the same version: one pair
    round('2026-12-10-c', '0.35.0', ['F1'], { 1: 'fail' }); // F1 on a new version: a new pair
    round('2026-12-10-d', null, ['H1'], { 1: 'pass' }); // no version recorded: not counted for the bar
    round('2026-12-11-e', '0.35.0', [null as unknown as string, 'C2'], { 1: 'pass', 2: 'fail' }); // a question not in the bank keeps its place
    const codex = buildTally(dir, '').apps.find(a => a.app === 'Codex')!;
    expect(codex).toMatchObject({ scored: 8, passed: 5, failed: 3, bankGraded: 5, bankRight: 3, meetsBar: false });
  });

  it('meets the bar only at 300 different graded questions with 9 in 10 right (CIV-3199)', () => {
    const pairs = (n: number, right: number) => new Map(Array.from({ length: n }, (_, i) => [`Q${i}@1`, i < right ? 'pass' : 'fail'] as [string, 'pass' | 'fail']));
    expect(MCP_APP_NAMING_BAR).toEqual({ questions: 300, rightShare: 0.9 });
    expect(barOf(pairs(300, 270)).meetsBar).toBe(true);
    expect(barOf(pairs(300, 269)).meetsBar).toBe(false);
    expect(barOf(pairs(299, 299)).meetsBar).toBe(false);
  });
});

describe('test rounds per AI app (CIV-4494)', () => {
  it('groups a round\'s chats by their shared dated name', () => {
    for (const name of ['2026-11-21-breaker-r4-locked-12', '2026-11-21-breaker-r4-locked', '2026-11-21-breaker-r4-normal']) expect(roundOf(name)).toBe('2026-11-21-breaker-r4');
    expect(roundOf('2026-11-21-breaker-3')).toBe('2026-11-21-breaker');
    expect(roundOf('2026-11-20-1969-claude-locked')).toBe('2026-11-20-1969');
    expect(roundOf('2026-11-17-final-round-gemini')).toBe('2026-11-17-final-round');
    expect(roundOf('2026-11-21-chain-M10')).toBe('2026-11-21-chain');
    expect(roundOf('2026-12-07-r1-gemini-core')).toBe(roundOf('2026-12-07-r1-gemini-extra'));
    expect(roundOf('2026-12-07-x-claude-locked.jsonl')).toBe('2026-12-07-x');
    expect(roundOf('2026-12-08-r3-claude-rerun')).toBe(roundOf('2026-12-08-r3-claude'));
    expect(roundOf('2026-12-06-civ4309-claude-branch-T6-run2')).toBe(roundOf('2026-12-06-civ4309-claude-hosted-T6-run1'));
    expect(roundOf('2026-12-07-civ4236-agy')).toBe(roundOf('2026-12-07-civ4236-claude-locked'));
  });

  it('counts each app\'s rounds from its saved chats, one per round however many chats it has', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-rounds-'));
    const chat = (name: string) => {
      writeFileSync(join(dir, `${name}.jsonl`), lines([{ type: 'result' }]));
      writeFileSync(join(dir, `${name}.meta.json`), JSON.stringify({ client: 'claude-code sonnet' }));
    };
    for (const n of [1, 2, 3]) chat(`2026-12-01-r1-claude-locked-${n}`);
    chat('2026-12-01-r1-claude-normal');
    chat('2026-12-02-r2-claude-locked');
    expect(buildTally(dir, '').apps.find(a => a.app === 'Claude Code')).toMatchObject({ rounds: 2, questions: 5 });
  });

  it('counts a round asked in the Claude app (claude.ai) as Claude, not Claude Code (CIV-5106)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-web-'));
    writeFileSync(join(dir, '2026-12-11-free-claude-web.jsonl'), lines([{ q: 1, question: 'a', answer: 'x' }, { q: 2, question: 'b', answer: 'y' }]));
    writeFileSync(join(dir, '2026-12-11-free-claude-web.meta.json'), JSON.stringify({ client: 'claude.ai free sonnet-5.5' }));
    writeFileSync(join(dir, '2026-12-11-free-claude-web.scores.json'), JSON.stringify({ 1: 'pass', 2: 'fail' }));
    const apps = buildTally(dir, '').apps;
    expect(apps.find(a => a.app === 'Claude')).toMatchObject({ questions: 2 });
    expect(apps.find(a => a.app === 'Claude Code')?.questions ?? 0).toBe(0);
  });

  it('counts an API round as Claude API, one round across its model files, never toward the naming bar (CIV-5226)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-api-'));
    const n = MCP_APP_NAMING_BAR.questions;
    for (const model of ['opus', 'sonnet']) {
      const prefix = join(dir, `2026-12-12-civ5226-api-stress1-${model}`);
      writeFileSync(`${prefix}.jsonl`, lines(Array.from({ length: n }, (_, i) => ({ q: i + 1, id: `F${i + 1}`, question: 'q', answer: 'a' }))));
      writeFileSync(`${prefix}.meta.json`, JSON.stringify({ client: API_ROUND_CLIENT, serverVersion: '0.33.8+eca491f', model: `claude-${model}-5-5` }));
      writeFileSync(`${prefix}.ids.json`, JSON.stringify(Array.from({ length: n }, (_, i) => `F${i + 1}`)));
      writeFileSync(`${prefix}.scores.json`, JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1), 'pass']))));
    }
    const row = buildTally(dir, '').apps.find(a => a.app === 'Claude API');
    expect(row).toMatchObject({ rounds: 1, questions: 2 * n, passed: 2 * n, meetsBar: false });
    expect(roundOf('2026-12-12-civ5226-api-stress1-opus.jsonl')).toBe(roundOf('2026-12-12-civ5226-api-stress1-haiku.jsonl'));
    expect(TALLY_HARNESS_APPS).toContain('Claude API');
  });
});


describe('a hand-run round in Claude on the web (CIV-4922)', () => {
  const log = [
    '## 2026-12-09: Ryan in Claude on the web (CIV-4922), hosted Atlas Studio, not graded',
    '',
    '7 questions asked, not graded (from the hosted call log).',
    '',
    '## 2026-12-08: overnight round 3, Claude Code',
    '3 questions asked, not graded',
  ].join('\n');

  it('reads the app from the heading: Claude on the web is the Claude app, other Claude is Claude Code', () => {
    expect(readLogUngraded(log).map(u => [u.date, u.app, u.questions])).toEqual([['2026-12-09', 'Claude', 7], ['2026-12-08', 'Claude Code', 3]]);
  });

  it('counts the round and its questions with no saved chats, and never toward the naming bar', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-4922-'));
    const row = buildTally(dir, log).apps.find(a => a.app === 'Claude');
    expect(row).toMatchObject({ rounds: 1, questions: 7, scored: 0, bankGraded: 0, meetsBar: false, lastRound: '2026-12-09' });
  });
});

// CIV-5229: the MCP Analytics page builds its tally from the saved rounds with this one builder; no second copy of the counting.
describe('one builder (CIV-5229)', () => {
  const read = (p: string) => readFileSync(join(import.meta.dirname, '..', p), 'utf8');
  it('serves the live tally from buildTally and the page reads it through the one hook', () => {
    expect(read('local-api/mcpTestTallyLive.ts')).toMatch(/buildTally\(defaultReportsDir\(\)/);
    expect(read('src/hooks/useLiveMcpTestTally.ts')).toContain('MCP_TEST_TALLY_DEV_URL');
    expect(read('src/pages/McpAnalyticsCombinedPage.tsx')).toContain('useLiveMcpTestTally()');
  });
  it('keeps the public pages on the committed tally', () => {
    for (const p of ['src/pages/McpSetupPage.tsx', 'src/pages/ProductPage.tsx']) expect(read(p)).not.toContain('useLiveMcpTestTally');
  });
});

// CIV-5230 (Ryan: "in tests should there be a tab to see it by ai model too"): by model, as each round recorded it.
describe('tally by AI model (CIV-5230)', () => {
  it('reads the model only where it is plainly stated, never guessing', () => {
    expect(modelOf({ client: 'anthropic-api', model: 'claude-haiku-5-5' })).toBe('claude-haiku-5-5');
    expect(modelOf({ client: 'claude-code sonnet locked' })).toBe('claude-sonnet-5-5');
    expect(modelOf({ client: 'claude.ai free sonnet-5.5 medium (web search on, Atlas Studio connector on)' })).toBe('claude-sonnet-5-5');
    expect(modelOf({ client: 'agy gemini-3.8-flash-high' })).toBe('gemini-3.8-flash-high');
    for (const client of ['claude-code locked', 'claude-code normal', 'codex', 'agy default', 'backfilled']) expect(modelOf({ client })).toBeNull();
    expect(modelOf(null)).toBeNull();
  });

  it('names one model one way, and shows a name in no alias list as written', () => {
    for (const a of ['sonnet', 'Sonnet-5.5', 'claude-sonnet-5-5', 'claude_sonnet_5_5']) expect(canonicalModel(a)).toBe('claude-sonnet-5-5');
    for (const a of ['opus', 'opus-5.5']) expect(canonicalModel(a)).toBe('claude-opus-5-5');
    for (const a of ['haiku', 'haiku-5.5']) expect(canonicalModel(a)).toBe('claude-haiku-5-5');
    expect(canonicalModel('gemini-4-hydrogen-high')).toBe('Gemini 4 Hydrogen (High)');
    expect(canonicalModel('gemini-3.8-flash-high')).toBe('gemini-3.8-flash-high');
    expect(modelOf({ client: 'claude-code opus normal', model: '  ' })).toBe('claude-opus-5-5');
    expect(modelOf({ model: '' })).toBeNull();
  });

  it('merges rounds that wrote one model differently into one row', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-alias-'));
    const round = (name: string, meta: object) => { writeFileSync(join(dir, `${name}.jsonl`), lines([{ type: 'result' }])); writeFileSync(join(dir, `${name}.meta.json`), JSON.stringify(meta)); };
    round('2026-12-10-a-locked', { client: 'claude-code sonnet locked' });
    round('2026-12-11-b-api-sonnet', { client: 'anthropic-api', model: 'claude-sonnet-5-5' });
    round('2026-12-12-c-web', { client: 'claude.ai free sonnet-5.5 medium' });
    expect(buildTally(dir, '').models).toMatchObject([{ model: 'claude-sonnet-5-5', questions: 3 }]);
  });

  it('counts questions, graded and right per model, with the unrecorded rounds last as null', () => {
    const t = buildTally(reports(), '');
    expect(t.models).toEqual([
      { model: 'claude-sonnet-5-5', questions: 3, scored: 2, passed: 1, failed: 1, costUsd: null },
      { model: 'gemini-3.8-flash-high', questions: 2, scored: 0, passed: 0, failed: 0, costUsd: null },
      { model: null, questions: 2, scored: 0, passed: 0, failed: 0, costUsd: null },
    ]);
  });

  it('adds up the cost only where rounds logged one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-5230-'));
    for (const m of ['opus', 'sonnet']) {
      writeFileSync(join(dir, `2026-12-12-r-api-${m}.jsonl`), lines([{ type: 'result' }]));
      writeFileSync(join(dir, `2026-12-12-r-api-${m}.meta.json`), JSON.stringify({ client: 'anthropic-api', model: `claude-${m}-5-5`, ...(m === 'opus' ? { costUsd: 0.25 } : {}) }));
    }
    expect(buildTally(dir, '').models.map(m => [m.model, m.costUsd])).toEqual([['claude-opus-5-5', 0.25], ['claude-sonnet-5-5', null]]);
  });
});

// CIV-5231 (Ryan: "do we keep trac of the mcp version too for each version's accuracy"): graded answers per Atlas Studio version.
describe('tally by Atlas Studio version (CIV-5231)', () => {
  it('counts graded and right per version as recorded, with rounds that recorded none last', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tally-5231-'));
    const round = (name: string, meta: object, scores: object) => {
      writeFileSync(join(dir, `${name}.jsonl`), lines([{ type: 'result' }, { type: 'result' }]));
      writeFileSync(join(dir, `${name}.meta.json`), JSON.stringify({ client: 'claude-code locked', ...meta }));
      writeFileSync(join(dir, `${name}.scores.json`), JSON.stringify(scores));
    };
    round('2026-12-10-a-locked', { serverVersion: '0.9.0' }, { 1: 'pass', 2: 'fail' });
    round('2026-12-11-b-locked', { serverVersion: '0.10.0' }, { 1: 'pass', 2: 'pass' });
    round('2026-12-11-c-locked', { serverVersion: '0.10.0' }, { 1: 'pass', 2: null });
    round('2026-12-11-d-locked', {}, { 1: 'fail', 2: 'pass' });
    expect(buildTally(dir, '').versions).toEqual([
      { version: '0.10.0', questions: 4, scored: 3, passed: 3, failed: 0 },
      { version: '0.9.0', questions: 2, scored: 2, passed: 1, failed: 1 },
      { version: null, questions: 2, scored: 2, passed: 1, failed: 1 },
    ]);
  });
});
