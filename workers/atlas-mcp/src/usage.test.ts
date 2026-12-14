import { describe, expect, it, vi } from 'vitest';
import { readUsage, USAGE_SQL, usageByDay, usageSince } from './usage';
import { TAGS_SQL } from '../../../shared/mcpInclude';

// The MCP page's usage chart (Ryan, 2026-11-22): calls and questions per day, every tester together; CIV-4621: Toronto days.
describe('usage per day', () => {
  it('reads from a day before the first Toronto day, so none of it is cut off', () => {
    expect(usageSince(new Date('2026-11-22T17:00:00Z'), 28)).toBe('2026-10-25T00:00:00.000Z');
    expect(usageSince(new Date('2026-11-23T02:00:00Z'), 28)).toBe('2026-10-25T00:00:00.000Z'); // 9 PM on the 22nd in Toronto
  });
  it('reads each call with its question ID', () => {
    expect(USAGE_SQL).toContain('question_id');
    expect(USAGE_SQL).not.toContain('GROUP BY');
  });
  it('counts a call by its Toronto day, and a question as a non-blank ID within one day (#1709, #1706)', async () => {
    const all = vi.fn().mockResolvedValue({ results: [
      { at: '2026-11-22T10:00:00Z', question_id: 'a' },
      { at: '2026-11-22T11:00:00Z', question_id: 'a' },
      { at: '2026-11-23T02:30:00Z', question_id: 'b' }, // 9:30 PM on the 22nd in Toronto
      { at: '2026-11-23T05:30:00Z', question_id: ' ' }, // 12:30 AM on the 23rd in Toronto
      { at: '2026-10-20T10:00:00Z', question_id: 'old' },
    ] });
    const bind = vi.fn().mockReturnValue({ all });
    const db = { prepare: vi.fn().mockReturnValue({ bind }) } as unknown as D1Database;
    expect(await usageByDay(db, new Date('2026-11-23T12:00:00Z'), 28)).toEqual([
      { date: '2026-11-22', calls: 3, questions: 2 },
      { date: '2026-11-23', calls: 1, questions: 0 },
    ]);
    expect(bind).toHaveBeenCalledWith('2026-10-26T00:00:00.000Z');
  });
  it('CIV-5502: reads each call\'s Include tags and counts every tag set on its own too', async () => {
    expect(USAGE_SQL).toContain(TAGS_SQL);
    expect(USAGE_SQL).toContain('LEFT JOIN testers t ON t.name = c.tester');
    const all = vi.fn().mockResolvedValue({ results: [
      { at: '2026-11-22T10:00:00Z', question_id: 'a', tags: 'external' },
      { at: '2026-11-22T11:00:00Z', question_id: 'b', tags: 'internal,automation' },
      { at: '2026-11-22T12:00:00Z', question_id: 'b', tags: 'internal,automation' },
    ] });
    const db = { prepare: vi.fn().mockReturnValue({ bind: vi.fn().mockReturnValue({ all }) }) } as unknown as D1Database;
    const u = await readUsage(db, new Date('2026-11-23T12:00:00Z'), 28);
    expect(u.days).toEqual([{ date: '2026-11-22', calls: 3, questions: 2 }]);
    expect(u.byTags).toEqual({
      external: [{ date: '2026-11-22', calls: 1, questions: 1 }],
      'internal,automation': [{ date: '2026-11-22', calls: 2, questions: 1 }],
    });
  });
});
