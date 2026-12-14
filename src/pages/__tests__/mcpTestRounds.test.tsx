import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import DataTable from '../../components/ui/DataTable';
import { testColumns } from '../mcpTestColumns';
import { MCP_DOCS } from '../../../shared/mcpDocsCopy';
import { countText, percentText } from '../../../shared/numberText';
import { MCP_TEST_TALLY, type TallyApp, type TallyRow } from '../../../shared/mcpTestTally';

const TT = MCP_DOCS.tests;
/** CIV-3199: the bank counts (not shown in this table) come from the shared tally, never typed here. */
const bankOf = (app: TallyApp) => { const r = MCP_TEST_TALLY.apps.find(a => a.app === app); return { bankGraded: r?.bankGraded ?? 0, bankRight: r?.bankRight ?? 0, meetsBar: r?.meetsBar ?? false }; };
const ROWS: TallyRow[] = [
  { app: 'Claude Code', rounds: 4, questions: 50, scored: 10, passed: 7, failed: 3, lastRound: '2026-11-28', ...bankOf('Claude Code') },
  { app: 'Gemini', rounds: 1, questions: 20, scored: 0, passed: 0, failed: 0, lastRound: '2026-11-18', ...bankOf('Gemini') },
];

function table() {
  const { container } = render(<DataTable columns={testColumns} rows={ROWS} rowKey={r => r.app} />);
  const headers = [...container.querySelectorAll('thead th')].map(th => th.textContent);
  const cells = (app: string) => {
    const row = [...container.querySelectorAll('tbody tr')].find(tr => tr.textContent?.includes(app))!;
    return Object.fromEntries([...row.querySelectorAll('th, td')].map((c, i) => [headers[i], c.textContent]));
  };
  return { headers, cells };
}

// CIV-4221: the Test rounds table shows how many questions were scored, between Questions and Passed, and the pass rate
// reads against Scored, not every question asked.
describe('MCP page Test rounds table (CIV-4221)', () => {
  it('puts Scored between Questions and Passed', () => {
    const { headers } = table();
    // CIV-5499: the core columns first, the app's own (rounds, last round) after them.
    expect(headers).toEqual([TT.app, TT.questions, TT.scored, TT.passed, TT.failed, TT.rate, TT.rounds, TT.lastRound]);
  });

  it("counts each app's test rounds (CIV-4494)", () => {
    expect(table().cells('Claude Code')[TT.rounds]).toBe(countText(4));
  });

  it('reads the pass rate against Scored', () => {
    const c = table().cells('Claude Code');
    expect(c[TT.scored]).toBe(countText(10));
    expect(c[TT.rate]).toBe(percentText(7 / 10));
  });

  it('keeps the not-scored wording where nothing was scored', () => {
    const c = table().cells('Gemini');
    expect(c[TT.questions]).toBe(countText(20));
    // CIV-4927 (Ryan: "N/A instead of Nots cored"): one short word, so the cells stay on one line.
    expect(TT.notScored).toBe('N/A');
    for (const col of [TT.scored, TT.passed, TT.failed, TT.rate]) expect(c[col]).toBe(TT.notScored);
  });
});
