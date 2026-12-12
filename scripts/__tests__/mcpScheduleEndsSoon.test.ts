import { describe, expect, it } from 'vitest';
import { scheduleEndsSoon, withScheduleWarning } from '../../mcp/toolHelpers';

// CIV-2081: an answer whose schedule ends within FEED_EXPIRING_DAYS says so beside its figures.
describe('schedule ending soon', () => {
  const today = '2026-11-21';
  it('warns within the window, counting days', () => {
    expect((scheduleEndsSoon({ scheduleValidThrough: '2026-11-25' }, today) as { scheduleEndsSoon: string }).scheduleEndsSoon).toMatch(/^This schedule ends in 4 days \(2026-11-25\)/);
    expect((scheduleEndsSoon({ scheduleValidThrough: '2026-11-21' }, today) as { scheduleEndsSoon: string }).scheduleEndsSoon).toMatch(/ends today/);
    expect((scheduleEndsSoon({ scheduleValidThrough: '2026-11-28' }, today) as { scheduleEndsSoon?: string }).scheduleEndsSoon).toBeTruthy();
  });

  it('says when the schedule has already ended (#1955)', () => {
    // CIV-4443: kept with its figures until 90 days after the end; 2026-09-01 is 81 days before `today`.
    const r = scheduleEndsSoon({ scheduleValidThrough: '2026-09-01', rows: [1] }, today) as { scheduleEnded?: string; scheduleEndsSoon?: string; rows?: number[] };
    expect(r.rows).toEqual([1]);
    expect(r.scheduleEnded).toMatch(/^This schedule ended on 2026-09-01\./);
    expect(r.scheduleEndsSoon).toBeUndefined();
    expect((scheduleEndsSoon({ scheduleValidThrough: '2026-11-20' }, today) as { scheduleEnded?: string }).scheduleEnded).toBeTruthy();
  });

  it('leaves answers alone that carry no date', () => {
    for (const r of [{ scheduleValidThrough: null }, 'text', null]) {
      expect(scheduleEndsSoon(r, today)).toBe(r);
    }
  });

  // CIV-5153 (#1584): an answer that ends later, or has no end date, gets the note to give it, right after the date.
  it('adds the end-date note beside a later or undated end', () => {
    const later = scheduleEndsSoon({ scheduleValidThrough: '2026-11-29', source: 's' }, today) as Record<string, unknown>;
    expect(Object.keys(later)).toEqual(['scheduleValidThrough', 'scheduleValidThroughNote', 'source']);
    expect(later.scheduleValidThroughNote).toBe("Give the schedule's end date with the figures, in the same answer: the schedule runs until November 29, 2026.");
    expect(later.scheduleEndsSoon).toBeUndefined();
    const undated = scheduleEndsSoon({ scheduleValidThrough: 'no end date' }, today) as Record<string, unknown>;
    expect(undated.scheduleValidThroughNote).toBe("Say with the figures that the agency's schedule gives no end date.");
  });

  it('wraps every handler', async () => {
    const soon = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const h = withScheduleWarning({ t: async () => ({ scheduleValidThrough: soon }) });
    expect(await h.t({})).toHaveProperty('scheduleEndsSoon');
  });
});
