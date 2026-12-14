// CIV-5530: one link's last 7 days of calls and questions, from its call log by the usage chart's own rule.
import { describe, expect, it } from 'vitest';
import { linkUsage } from '../mcp-testers';

describe('linkUsage (CIV-5530)', () => {
  it('fills 7 days, counts the link\'s calls and questions, and leaves out older calls', async () => {
    const calls = [
      { id: 1, at: '2026-12-13T15:00:00.000Z', tool: 't', question: 'q', question_id: 'a', ok: 1, ms: 1 },
      { id: 2, at: '2026-12-13T15:01:00.000Z', tool: 't', question: 'q', question_id: 'a', ok: 1, ms: 1 },
      { id: 3, at: '2026-11-01T15:00:00.000Z', tool: 't', question: 'q', question_id: 'b', ok: 1, ms: 1 },
    ];
    const get = async () => new Response(JSON.stringify({ calls }));
    const r = await linkUsage(get, 'x', new Date('2026-12-13T20:00:00.000Z'));
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.days).toHaveLength(7);
    expect(r.days.at(-1)).toMatchObject({ calls: 2, questions: 1 });
    expect(r.days.reduce((n, d) => n + d.calls, 0)).toBe(2);
    expect(r.complete).toBe(true);
  });
});
