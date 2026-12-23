// CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every
// question on its own page. CIV-5979 (Ryan: "should this rlly be in this part or no", picked 1): the test questions moved to
// Testing; the Questions page keeps what people asked through links.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_QUESTIONS_PATH } from '../../../shared/rules/paths';
import { FEATURE_ROUTES } from '../../../shared/rules/flags';
import { MCP_SUBPAGES } from '../McpPageLayout';
import { questionMatches } from '../mcpTestColumns';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const row = (id: string, lastAsked: string, failed = 0) => ({ id, text: `Question ${id}`, area: 'Frequency', asked: 3, passed: 3 - failed, failed, avgCalls: null, avgCostUsd: null, lastAsked });

describe('the Questions page (CIV-5772)', () => {
  it('has its own route and a place in the MCP pages\' menu', () => {
    expect(FEATURE_ROUTES.mcpQuestions).toBe(MCP_QUESTIONS_PATH);
    expect(MCP_SUBPAGES.some(p => p.href === MCP_QUESTIONS_PATH)).toBe(true);
    expect(src('../../main.tsx')).toMatch(/path=\{FEATURE_ROUTES\.mcpQuestions\} element=\{<McpQuestionsPage \/>\}/);
  });

  it('Analytics has no list of questions', () => {
    // CIV-5977 (Ryan: "feel like we should get rid of the asked section then in the analuytics page ngl"): Analytics has no
    // Asked section; what people asked is on the Questions page.
    expect(src('../McpAnalyticsPage.tsx')).not.toMatch(/ExternalQuestions|mcp-external-questions/);
  });

  it('the page keeps only link questions (CIV-5979), in the shared layout, and the test questions\' search matches ID, words or area', () => {
    const page = src('../McpQuestionsPage.tsx');
    for (const used of ['McpPageLayout', 'ExternalQuestionsTable', 'SearchBox']) expect(page).toContain(used);
    expect(page).not.toMatch(/questionColumns|questionTableRows|useLiveMcpTestTally|TestQuestions/);
    expect(questionMatches(row('ST34', '2026-12-14'), 'st3')).toBe(true);
    expect(questionMatches(row('ST34', '2026-12-14'), 'frequency')).toBe(true);
    expect(questionMatches(row('ST34', '2026-12-14'), 'bunching')).toBe(false);
  });

  it('the Test Questions table, with its filters, is on the Testing page (CIV-5979, Ryan picked 1)', () => {
    expect(src('../McpTestingPage.tsx')).toMatch(/<Section id="mcp-questions"><TestQuestions tally=\{tally\} \/><\/Section>/);
    const table = src('../mcp/McpTestQuestions.tsx');
    for (const used of ['questionColumns', 'questionTableRows', 'matchesResult', 'inDateWindow', 'SearchBox', 'DataTable', 'rows.slice(0, MCP_RECENT_QUESTIONS_SHOWN)', 'SHOW_MORE_RESULTS_LABEL']) expect(table).toContain(used);
  });
});
