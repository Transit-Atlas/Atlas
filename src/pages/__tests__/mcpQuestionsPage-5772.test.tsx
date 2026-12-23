// CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every
// question on its own page. CIV-6891 (Ryan, of the test questions on Testing: "it looks ugly and is inconvenient on a analytics
// page and we have a questions pag for mcp so idgi"): they are on the Questions page too, under the link questions.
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

  it('the page lists the link questions, then the test questions (CIV-6891), in the shared layout, and the test questions\' search matches ID, words or area', () => {
    const page = src('../McpQuestionsPage.tsx');
    for (const used of ['McpPageLayout', 'ExternalQuestionsTable', 'SearchBox']) expect(page).toContain(used);
    expect(page.match(/<(ExternalQuestionsTable|TestQuestions)\b/g)).toEqual(['<ExternalQuestionsTable', '<TestQuestions']);
    expect(questionMatches(row('ST34', '2026-12-14'), 'st3')).toBe(true);
    expect(questionMatches(row('ST34', '2026-12-14'), 'frequency')).toBe(true);
    expect(questionMatches(row('ST34', '2026-12-14'), 'bunching')).toBe(false);
  });

  it('the Test Questions table, with its filters, is on no other MCP page (CIV-6891)', () => {
    for (const page of ['../McpTestingPage.tsx', '../McpAnalyticsPage.tsx']) expect(src(page)).not.toMatch(/TestQuestions|questionColumns|questionTableRows/);
    const table = src('../mcp/McpTestQuestions.tsx');
    for (const used of ['questionColumns', 'questionTableRows', 'matchesResult', 'inDateWindow', 'SearchBox', 'DataTable', 'rows.slice(0, MCP_RECENT_QUESTIONS_SHOWN)', 'SHOW_MORE_RESULTS_LABEL']) expect(table).toContain(used);
  });
});
