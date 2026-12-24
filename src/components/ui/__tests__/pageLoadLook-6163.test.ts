// CIV-6163 (Ryan, 2026-12-21, picked 1: "One look for every page; the maps keep their loading pill"): every page that isn't a map
// shows its main load through PageLoadState, the same loading line and the same "couldn't load" line with a Retry button, and keeps
// its own failure words. A page that goes back to its own loading or failure paragraph fails here.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const PAGES = [
  'src/pages/BuildStatsPage.tsx',
  'src/pages/AnalyticsPage.tsx',
  'src/pages/InternalResearchPage.tsx',
  'src/pages/McpQuestionsPage.tsx',
  'src/pages/StudioCoveragePage.tsx',
  'src/pages/mcp/McpCalls.tsx',
  'src/pages/mcp/McpOverview.tsx',
  'src/pages/mcp/McpLinksTable.tsx',
  'src/apps/history/HistoryChooserPanel.tsx',
  'src/apps/live/LiveReportShell.tsx',
];
const read = (p: string) => readFileSync(p, 'utf8');

describe('one page load look with Retry (CIV-6163)', () => {
  it.each(PAGES)('%s uses PageLoadState', p => {
    expect(read(p)).toMatch(/import PageLoadState from /);
  });

  // Not a page's main load, so they keep their own line: the questions page's "show more" read (reading, moreFailed) and a
  // tester card's own call list in the links table.
  const OWN_LINES: Record<string, number> = { 'src/pages/McpQuestionsPage.tsx': 2, 'src/pages/mcp/McpLinksTable.tsx': 1 };
  it.each(PAGES)('%s writes no loading or failure paragraph of its own for its main load', p => {
    const own = read(p).match(/<p className=\{(PAGE_LEAD|PARAGRAPH)\}>\{\w+(\.\w+)*\.(loading|unavailable)\}<\/p>/g) ?? [];
    expect(own.length).toBe(OWN_LINES[p] ?? 0);
  });

  it('Live\'s report shell no longer writes its own loading line', () => {
    expect(read('src/apps/live/LiveReportShell.tsx')).not.toMatch(/loadingText\(/);
  });

  // The 2026-12-21 critic: each page keeps the loading words it had (Ryan's option 1 changed the look, not the words), History's
  // panel keeps its padding and spinner, and a Live failure keeps its title and links and names the page, never a local server.
  it('pages with their own loading words pass them on', () => {
    for (const p of ['src/pages/BuildStatsPage.tsx', 'src/pages/AnalyticsPage.tsx', 'src/pages/InternalResearchPage.tsx', 'src/pages/mcp/McpCalls.tsx', 'src/pages/mcp/McpLinksTable.tsx', 'src/pages/McpQuestionsPage.tsx']) {
      expect(read(p), p).toMatch(/<PageLoadState state="loading"[^>]* loading=\{|state=\{\w+\.state[^}]*\} what="[^"]+" loading=\{/);
    }
  });

  it('History\'s list sits in its panel; Live\'s failure keeps its frame and names the page', () => {
    expect(read('src/apps/history/HistoryChooserPanel.tsx')).toMatch(/place="panel"/);
    const shell = read('src/apps/live/LiveReportShell.tsx');
    expect(shell).toMatch(/<EmptyPage title=\{failed\.title\} block=\{<PageLoadState state="error"[^>]*failed=\{loadErrorText\(loadingTitle\)\}/);
    expect(shell).not.toMatch(/LIVE_API_NO_ANSWER/);
  });

  it('every failed load PageLoadState shows can be retried: useFetchJson and the Live reads carry a retry', () => {
    expect(read('src/hooks/useFetchJson.ts')).toMatch(/retry/);
    expect(read('src/hooks/useLiveDashboard.ts')).toMatch(/kind: 'error'; reason: string; retry: \(\) => void/);
    expect(read('src/apps/live/LiveAgencyPage.tsx')).toMatch(/kind: 'error'; reason: string; retry: \(\) => void/);
  });
});
