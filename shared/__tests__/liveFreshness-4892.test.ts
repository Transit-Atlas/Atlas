import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { liveNowFreshness, livePastFreshness, schedulesFreshness } from '../liveFreshness';
import { STALE_AFTER_DAYS, analysisAge } from '../liveDashboard';
import { LIVE_STALE_PACES, livePaceSec } from '../rules/live';
import { MCP_DOCS } from '../mcpDocsCopy';

const NOW = Date.parse('2026-12-09T15:00:00Z');
const nowSec = NOW / 1000;
const dayBefore = (n: number) => new Date(NOW - n * 86_400_000).toISOString().slice(0, 10);

describe('MCP page freshness dots (CIV-4892)', () => {
  it('Schedules: ready is live, not ready unavailable, unread none', () => {
    expect(schedulesFreshness(true)).toBe('live');
    expect(schedulesFreshness(false)).toBe('unavailable');
    expect(schedulesFreshness(null)).toBeNull();
  });

  it('Live now reads the agency with the newest reading by Live\'s own rule', () => {
    const limit = LIVE_STALE_PACES * livePaceSec('ttc');
    expect(liveNowFreshness([{ slug: 'ttc', newestSec: nowSec - 10, failed: false }, { slug: 'ttc', newestSec: nowSec - 99_999, failed: false }], nowSec)).toBe('live');
    expect(liveNowFreshness([{ slug: 'ttc', newestSec: nowSec - limit - 1, failed: false }], nowSec)).toBe('delayed');
    expect(liveNowFreshness([{ slug: 'ttc', newestSec: null, failed: true }], nowSec)).toBe('unavailable');
    expect(liveNowFreshness(null, nowSec)).toBeNull();
  });

  it('Live past turns delayed past the analysis\'s own stale limit, from the newest day', () => {
    expect(livePastFreshness([dayBefore(STALE_AFTER_DAYS + 3), dayBefore(STALE_AFTER_DAYS)], NOW)).toBe('live');
    expect(livePastFreshness([dayBefore(STALE_AFTER_DAYS + 1), null], NOW)).toBe('delayed');
    expect(livePastFreshness([null], NOW)).toBe('unavailable');
    expect(livePastFreshness(null, NOW)).toBeNull();
    expect(analysisAge(dayBefore(STALE_AFTER_DAYS + 1), NOW).stale).toBe(true);
  });

  it('guard: the page maps its three rows in order and draws Live\'s own dot, with no limit or colour of its own', () => {
    expect(MCP_DOCS.freshness.rows.map(r => r.data)).toEqual(['Schedules', 'Live now', 'Live past']);
    const page = readFileSync(new URL('../../src/pages/McpDocsPage.tsx', import.meta.url), 'utf8');
    expect(page).toMatch(/FRESHNESS_ROW_KEYS = \['schedules', 'liveNow', 'livePast'\]/);
    expect(page).toMatch(/<LiveStatusDot status=\{status\} \/>/);
    const reader = readFileSync(new URL('../liveFreshness.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../src/hooks/useMcpDataFreshness.ts', import.meta.url), 'utf8');
    expect(reader).not.toMatch(/--status-|86_400_000|\b(120|180)\b/);
    // One stale-day formula: freshness() and the dots both go through analysisAge.
    expect(readFileSync(new URL('../liveDashboard.ts', import.meta.url), 'utf8').match(/86_400_000/g)?.length).toBe(1);
  });
});
