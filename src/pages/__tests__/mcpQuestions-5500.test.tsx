/**
 * CIV-5500 (Ryan: "So why the fuck would we not make this a section on the page"): the MCP Analytics page has a Questions
 * section, one row per bank question, most failed first. The tally's rows are built from a small fixture of saved rounds.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import DataTable from '../../components/ui/DataTable';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { buildTally } from '../../../mcp/testTally';
import type { BankQuestion } from '../../../mcp/questionBank';
import { questionColumns, questionColumnsFor, questionTableRows } from '../mcpTestColumns';

const bank = (id: string, group: string, question: string): BankQuestion => ({ id, group, question, audience: 'planner', mustInclude: '', retired: null });
const BANK = [bank('F1', 'Frequency', 'TTC 504 AM peak frequency'), bank('F2', 'Frequency', 'GO Lakeshore West midday'), bank('H1', 'History', 'Never asked')];

let dir: string;
const round = (name: string, ids: string[], scores: Record<string, string | null>, lines: object[]) => {
  writeFileSync(join(dir, `${name}.ids.json`), JSON.stringify(ids));
  writeFileSync(join(dir, `${name}.scores.json`), JSON.stringify(scores));
  writeFileSync(join(dir, `${name}.meta.json`), JSON.stringify({ client: 'codex', serverVersion: '0.1' }));
  writeFileSync(join(dir, `${name}.jsonl`), lines.map(l => JSON.stringify(l)).join('\n'));
};
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tally-5500-'));
  mkdirSync(dir, { recursive: true });
  round('2026-12-10-a', ['F1', 'F2'], { 1: 'fail', 2: 'pass' }, [{ q: 1, question: 'x', tools: [{}, {}, {}] }, { q: 2, question: 'y', tools: [{}] }]);
  round('2026-12-12-b', ['F1', 'F2'], { 1: 'fail', 2: 'pass' }, [{ q: 1, question: 'x', tools: [{}] }, { q: 2, question: 'y', tools: [{}, {}, {}] }]);
  round('2026-12-12-c', ['F1'], { 1: 'pass' }, [{ q: 1, question: 'x' }]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('the Questions section (CIV-5500)', () => {
  const rows = () => buildTally(dir, '', BANK).questions;
  it('tallies one row per asked bank question: asked, passed, failed, calls, last day; never-asked ones have no row', () => {
    expect(rows()).toEqual([
      { id: 'F1', text: 'TTC 504 AM peak frequency', area: 'Frequency', asked: 3, passed: 1, failed: 2, avgCalls: 2, avgCostUsd: null, lastAsked: '2026-12-12' },
      { id: 'F2', text: 'GO Lakeshore West midday', area: 'Frequency', asked: 2, passed: 2, failed: 0, avgCalls: 2, avgCostUsd: null, lastAsked: '2026-12-12' },
    ]);
  });
  it('shows the columns in order, and the shared missing value where no round saved a cost', () => {
    expect(questionColumns.map(c => c.header)).toEqual([C.questions.question, C.questions.asked, C.tests.passed, C.tests.failed, C.tests.rate, C.questions.calls, C.questions.cost, C.questions.lastAsked]);
    const html = renderToStaticMarkup(<DataTable layout="page" columns={questionColumns} rows={questionTableRows(rows())} rowKey={r => r.id} caption="q" />);
    expect(html).toContain('TTC 504 AM peak frequency');
    expect(html).toContain('33%');
    expect(html).toContain(MISSING_VALUE);
  });
  it('has no cost column until a round saves a cost, then every column (CIV-6921)', () => {
    const none = rows();
    expect(questionColumnsFor(none).map(c => c.key)).toEqual(questionColumns.map(c => c.key).filter(k => k !== 'cost'));
    expect(questionColumnsFor([none[0], { ...none[1], avgCostUsd: 0.04 }])).toEqual(questionColumns);
    expect(C.questions.intro(false)).not.toMatch(/cost/i);
    expect(C.questions.intro(true)).toContain('Calls and cost average');
  });
  it('lists the most failed first', () => {
    const fixture = [{ id: 'A', failed: 1, asked: 9 }, { id: 'B', failed: 9, asked: 12 }, { id: 'C', failed: 1, asked: 20 }].map(r => ({ ...r, text: r.id, area: '', passed: 0, avgCalls: null, avgCostUsd: null, lastAsked: '2026-12-01' }));
    expect(questionTableRows(fixture).map(r => r.id)).toEqual(['B', 'C', 'A']);
  });
});
