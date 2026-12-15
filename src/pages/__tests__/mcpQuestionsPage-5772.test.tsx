// CIV-5772 (Ryan: "the questions go on forever this is why i asked if we should have a separate questions page"): every
// question on its own page; Analytics lists only the most recently asked few and links there.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_RECENT_QUESTIONS_SHOWN } from '../../../shared/rules/limits';
import { MCP_QUESTIONS_PATH } from '../../../shared/rules/paths';
import { FEATURE_ROUTES } from '../../../shared/rules/flags';
import { MCP_SUBPAGES } from '../McpPageLayout';
import { questionMatches, recentQuestionRows } from '../mcpTestColumns';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const row = (id: string, lastAsked: string, failed = 0) => ({ id, text: `Question ${id}`, area: 'Frequency', asked: 3, passed: 3 - failed, failed, avgCalls: null, avgCostUsd: null, lastAsked });

describe('the Questions page (CIV-5772)', () => {
  it('has its own route and a place in the MCP pages\' menu', () => {
    expect(FEATURE_ROUTES.mcpQuestions).toBe(MCP_QUESTIONS_PATH);
    expect(MCP_SUBPAGES.some(p => p.href === MCP_QUESTIONS_PATH)).toBe(true);
    expect(src('../../main.tsx')).toMatch(/path=\{FEATURE_ROUTES\.mcpQuestions\} element=\{<McpQuestionsPage \/>\}/);
  });

  it('Analytics lists at most the shared few, most recently asked first, and links to the page', () => {
    const rows = Array.from({ length: 25 }, (_, i) => row(`F${i}`, `2026-12-${String(i + 1).padStart(2, '0')}`, i % 3));
    const recent = recentQuestionRows(rows, MCP_RECENT_QUESTIONS_SHOWN);
    expect(recent).toHaveLength(MCP_RECENT_QUESTIONS_SHOWN);
    expect(recent[0].id).toBe('F24');
    // CIV-5775: the combined page and Testing both keep the short list.
    for (const page of ['../McpAnalyticsCombinedPage.tsx', '../McpTestingPage.tsx']) {
      expect(src(page)).toMatch(/recentQuestionRows\(\w+\.questions, MCP_RECENT_QUESTIONS_SHOWN\)/);
      expect(src(page)).not.toMatch(/questionTableRows\(/);
      expect(src(page)).toMatch(/to=\{MCP_QUESTIONS_PATH\}/);
    }
    // CIV-5772 critic: Analytics' External questions keep only the latest few too, with the link.
    const external = src('../mcp/McpExternalQuestions.tsx');
    const analyticsPart = external.slice(external.indexOf('export function ExternalQuestions()'));
    expect(analyticsPart).toMatch(/rows=\{rows\.slice\(0, MCP_RECENT_QUESTIONS_SHOWN\)\}/);
    expect(analyticsPart).toMatch(/to=\{MCP_QUESTIONS_PATH\}/);
  });

  it('the page uses the shared layout, table and Include menu, and its search matches ID, words or area', () => {
    const page = src('../McpQuestionsPage.tsx');
    for (const used of ['McpPageLayout', 'DataTable', 'questionColumns', 'useInclude', 'SearchBox']) expect(page).toContain(used);
    expect(questionMatches(row('ST34', '2026-12-14'), 'st3')).toBe(true);
    expect(questionMatches(row('ST34', '2026-12-14'), 'frequency')).toBe(true);
    expect(questionMatches(row('ST34', '2026-12-14'), 'bunching')).toBe(false);
  });
});
