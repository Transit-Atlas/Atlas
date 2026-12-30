import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { slimCatalog } from './splitBuild';
import { withScheduleWarning } from './toolHelpers';
import type { AtlasStore } from '../shared/mcpStore';

// CIV-6870 (Atlas-Internal#2101): Kingston 12's answer gave the Christmas break's trips and an end date of May 2, 2027, with no word of the break.
const agency = { slug: 'kingston', name: 'Kingston Transit', timezone: 'America/Toronto', lastFeedExpiry: '20270502' };
const NOTE = 'This route is on a temporary schedule until Jan 3.';

const storeWith = (more: object) => ({
  catalog: async () => [{ ...agency, ...more }], available: async () => new Set(['kingston']),
  meta: async () => new Map([['kingston', { shortName: '', parentAgency: null, timezone: 'America/Toronto' }]]),
  summaries: async () => ['12', '1'].map(n => ({ key: n, name: n, shortName: n, longName: null, mode: 'Bus' })),
  routeRows: async (_slug: string, day: string, key: string) => (key === '12' && day === 'Weekday' ? [{}, { temporaryService: true, temporaryUntil: '2027-01-03' }] : [{}]),
}) as unknown as AtlasStore;

describe('an answer read from a holiday or break week says so', () => {
  beforeEach(() => {
    vi.stubEnv('ATLAS_MCP_TODAY', '2026-12-22');
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 17), toFake: ['Date'] });
    data.useStore(storeWith({}));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  const ask = async (args: object, tool = 'route_frequency') =>
    (await withScheduleWarning({ [tool]: (_args: Record<string, unknown>) => ({ agency: 'Kingston Transit', scheduleValidThrough: '2027-05-02' }) })[tool]({ agency: 'Kingston', ...args })) as Record<string, string>;

  it('gives the route card\'s sentence for the day asked, beside the end date', async () => {
    const answer = await ask({ route: '12' });
    expect(answer.temporarySchedule).toBe(NOTE);
    expect(answer.temporaryScheduleNote).toContain('not the usual service');
    expect(answer.scheduleValidThrough).toBe('2027-05-02');
    for (const args of [{ route: '1' }, { route: '12', day: 'Saturday' }, { route: '99' }]) expect(await ask(args), JSON.stringify(args)).not.toHaveProperty('temporarySchedule');
  });
  it('gives the agency card\'s sentence where no route is named, on weekdays', async () => {
    const note = { temporaryService: true, temporaryUntil: '2027-01-03' };
    expect(slimCatalog([{ ...agency, ...note }])[0]).toMatchObject(note);
    data.useStore(storeWith(note));
    expect((await ask({}, 'routes_at_frequency')).temporarySchedule).toBe('This agency is on a temporary schedule until Jan 3.');
    expect(await ask({ day: 'Sunday' }, 'routes_at_frequency')).not.toHaveProperty('temporarySchedule');
    expect(await ask({ route: '1' })).not.toHaveProperty('temporarySchedule');
  });
  // CIV-7694: London's Saturday, read from Boxing Day, gave 24 routes and no word that an ordinary Saturday has 29.
  it('gives it for a Saturday or Sunday by that day\'s own mark, and leaves the other days without it', async () => {
    const note = { temporaryWeekend: { Saturday: '2026-12-27' } };
    expect(slimCatalog([{ ...agency, ...note }])[0]).toMatchObject(note);
    data.useStore(storeWith(note));
    expect((await ask({ day: 'Saturday' }, 'routes_at_frequency')).temporarySchedule).toBe('This agency is on a temporary schedule until Dec 27.');
    for (const args of [{}, { day: 'Sunday' }, { day: 'Saturday', route: '1' }]) expect(await ask(args, 'routes_at_frequency'), JSON.stringify(args)).not.toHaveProperty('temporarySchedule');
    vi.setSystemTime(Date.UTC(2026, 11, 28, 17));
    vi.stubEnv('ATLAS_MCP_TODAY', '2026-12-28');
    expect(await ask({ day: 'Saturday' }, 'routes_at_frequency')).not.toHaveProperty('temporarySchedule');
  });
  it('says nothing once the last day has passed, or in a tool that reads other dates', async () => {
    for (const tool of ['route_history', 'schedule_changes', 'route_now']) expect(await ask({ route: '12' }, tool), tool).not.toHaveProperty('temporarySchedule');
    vi.stubEnv('ATLAS_MCP_TODAY', '2027-01-04');
    vi.setSystemTime(Date.UTC(2027, 0, 4, 17));
    expect(await ask({ route: '12' })).not.toHaveProperty('temporarySchedule');
  });
});
