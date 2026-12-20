// CIV-5775 (Ryan, picked 1: "I think we can try 1 but keep the old version for now too"; spec ANALYTICS_PAGES.md): MCP
// Analytics shows External links only, from the hosted server; Testing shows every other group; no group is on both; the
// earlier combined page stays, labelled; both new pages use the shared Overview tiles.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tagsOfLink, included } from '../../../shared/mcpInclude';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { EXTERNAL_QUESTIONS_SQL } from '../../../shared/mcpLinks';
import { FEATURE_ROUTES } from '../../../shared/rules/flags';
import { MCP_ANALYTICS_COMBINED_PATH, MCP_ANALYTICS_PATH, MCP_TESTING_PATH } from '../../../shared/rules/paths';
import { MCP_SUBPAGES } from '../McpPageLayout';
import { ANALYTICS_INCLUDE } from '../McpAnalyticsPage';
import { TESTING_INCLUDE } from '../McpTestingPage';
import { OVERVIEW_ORDER_ANALYTICS } from '../mcp/McpOverview';

const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('MCP Analytics and Testing (CIV-5775)', () => {
  it('Analytics is External alone, Testing every other group, and no link shows on both', () => {
    expect(ANALYTICS_INCLUDE).toEqual(['external']);
    expect(TESTING_INCLUDE).toEqual(['internal']);
    // A link's group is its kind, automated or not (CIV-5774): each link is on exactly one page.
    for (const kind of ['tester', 'agency', 'internal']) for (const automated of [false, true]) {
      const tags = tagsOfLink(kind, automated);
      expect(included(ANALYTICS_INCLUDE, tags)).not.toBe(included(TESTING_INCLUDE, tags));
    }
  });

  it('Analytics reads the hosted server only: no local log, no test rounds, no Include menu', () => {
    const page = src('../McpAnalyticsPage.tsx');
    expect(page).toMatch(/<Calls include=\{ANALYTICS_INCLUDE\} hostedOnly( days=\{days\})? \/>/);
    expect(page).not.toMatch(/useLiveMcpTestTally|McpTestTallyTabs|useInclude|MenuButton/);
    expect(EXTERNAL_QUESTIONS_SQL).toMatch(/COALESCE\(t\.kind, ''\) != 'internal' AND/);
  });

  it('both pages use the shared Overview tiles, Analytics with Questions first and Calls on the second row', () => {
    for (const page of ['../McpAnalyticsPage.tsx', '../McpTestingPage.tsx']) expect(src(page)).toMatch(/<Overview include=/);
    expect(src('../mcp/McpOverview.tsx')).toMatch(/import FigureTile, \{ changeLine, FigureGrid[^\n]*\} from '..\/..\/components\/ui\/FigureTile'/);
    expect(OVERVIEW_ORDER_ANALYTICS).toEqual({ top: ['questions', 'links', 'returning'], bottom: ['perQuestion', 'calls'] });
    expect(C.overview.totals.links).toBe('Links used');
  });

  it('the three pages have routes and menu entries; the old one is labelled "External and internal combined"', () => {
    expect(FEATURE_ROUTES.mcpAnalytics).toBe(MCP_ANALYTICS_PATH);
    expect(FEATURE_ROUTES.mcpTesting).toBe(MCP_TESTING_PATH);
    expect(FEATURE_ROUTES.mcpAnalyticsCombined).toBe(MCP_ANALYTICS_COMBINED_PATH);
    expect(MCP_SUBPAGES.find(p => p.href === MCP_ANALYTICS_COMBINED_PATH)?.label).toBe('External and internal combined');
    expect(MCP_SUBPAGES.some(p => p.href === MCP_TESTING_PATH)).toBe(true);
    const main = src('../../main.tsx');
    for (const page of ['McpTestingPage', 'McpAnalyticsCombinedPage']) expect(main).toContain(`element={<${page} />}`);
  });
});
