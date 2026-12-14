import { describe, expect, it, vi } from 'vitest';
import { OVERVIEW_BEFORE_SQL, OVERVIEW_SQL, readOverview } from './overview';
import { TAGS_SQL } from '../../../shared/mcpInclude';

// CIV-5591: the MCP Analytics page's key figures, read as hourly totals so the answer stays small.
describe('overview read', () => {
  it('adds calls up per hour, link, question ID and Include tags', () => {
    expect(OVERVIEW_SQL).toContain('substr(c.at,1,13) AS hour');
    expect(OVERVIEW_SQL).toContain(TAGS_SQL);
    expect(OVERVIEW_SQL).toContain('LEFT JOIN testers t ON t.name = c.tester');
    expect(OVERVIEW_SQL).toContain('GROUP BY hour, c.tester, q, tags');
    expect(OVERVIEW_BEFORE_SQL).toContain('DISTINCT tester');
  });
  it('reads from a day before the first Toronto day of the period before, and the links seen before that', async () => {
    const rowsAll = vi.fn().mockResolvedValue({ results: [{ hour: '2026-12-10T15', tester: 'A', q: 'a', tags: 'external', calls: '3' }] });
    const beforeAll = vi.fn().mockResolvedValue({ results: [{ tester: 'A' }, { tester: 'B' }] });
    const binds: Record<string, unknown[]> = {};
    const db = { prepare: vi.fn((sql: string) => ({ bind: (...args: unknown[]) => { binds[sql] = args; return { all: sql === OVERVIEW_SQL ? rowsAll : beforeAll }; } })) } as unknown as D1Database;
    const got = await readOverview(db, new Date('2026-12-15T02:00:00Z')); // 9 PM on the 14th in Toronto
    expect(binds[OVERVIEW_SQL]).toEqual(['2026-10-19T00:00:00.000Z']);
    expect(binds[OVERVIEW_BEFORE_SQL]).toEqual(['2026-10-19T00:00:00.000Z']);
    expect(got).toEqual({ available: true, today: '2026-12-14', rows: [{ hour: '2026-12-10T15', tester: 'A', q: 'a', tags: 'external', calls: 3 }], before: ['A', 'B'] });
  });
});
