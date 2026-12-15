import { afterEach, describe, expect, it, vi } from 'vitest';
import { scheduleEndsSoon, endedLongIso } from './toolHelpers';
import { todayIso } from '../shared/nowClock';

// Atlas-Internal#1603: the MCP gate failed on its own after UTC midnight, since end-date wording ("ends tomorrow", the
// 7-day warning) read the real date. With the gate's fixed day (ATLAS_MCP_TODAY) the answers are the same on any day.
const answers = () => ['2026-12-12', '2026-12-19', '2026-09-01', '2027-03-01'].map(end => scheduleEndsSoon({ scheduleValidThrough: end, rows: [1] }));

describe('end-date wording reads the gate\'s fixed day (#1603)', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it('gives the same answers on two different days', () => {
    vi.stubEnv('ATLAS_MCP_TODAY', '2026-12-11');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    const first = answers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    expect(answers()).toEqual(first);
    expect(todayIso()).toBe('2026-12-11');
    expect((first[0] as { scheduleEndsSoon?: string }).scheduleEndsSoon).toMatch(/ends tomorrow \(2026-12-12\)/);
    expect(endedLongIso('2026-09-12')).toBe(false); // 90 days before the fixed day; 94 before the clock's
  });

  it('reads the clock when no day is fixed', () => {
    vi.stubEnv('ATLAS_MCP_TODAY', '');
    vi.stubEnv('ATLAS_MCP_NOW_AT', '');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T01:00:00Z'));
    expect(todayIso()).toBe('2026-12-12');
    expect((answers()[0] as { scheduleEndsSoon?: string }).scheduleEndsSoon).toMatch(/ends today/);
  });
});
