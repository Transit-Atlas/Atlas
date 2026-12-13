import { describe, expect, it } from 'vitest';
import { groupCallsByQuestion, type McpTesterCall } from '../mcpTesters';

const call = (id: number, at: string, tool: string, question_id: string | null, ok = 1, question: string | null = 'Q'): McpTesterCall => ({ id, at, tool, question, question_id, ok, ms: 1 });

// CIV-4623: the link card's Calls tab shows one row per question.
describe('calls grouped by question', () => {
  it('shows a repeated question once, with each tool counted and failures kept, newest question first', () => {
    const got = groupCallsByQuestion([
      call(1, '2026-12-07T10:00:00Z', 'route_history', 'a'),
      call(2, '2026-12-07T10:01:00Z', 'list_agencies', 'a', 0),
      call(3, '2026-12-07T10:02:00Z', 'route_history', 'a'),
      call(4, '2026-12-07T11:00:00Z', 'find_route', 'b', 1, 'Other'),
    ]);
    expect(got.map(g => g.key)).toEqual(['b', 'a']);
    expect(got[1].at).toBe('2026-12-07T10:02:00Z');
    expect(got[1].tools).toEqual([{ tool: 'route_history', count: 2, failed: 0 }, { tool: 'list_agencies', count: 1, failed: 1 }]);
  });
  it('groups calls with no question ID by their text', () => {
    expect(groupCallsByQuestion([call(1, '2026-12-07T10:00:00Z', 'a', null), call(2, '2026-12-07T10:01:00Z', 'b', null)])).toHaveLength(1);
  });
});
