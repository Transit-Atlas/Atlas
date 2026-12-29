/**
 * CIV-7335 (Transit-Atlas/Atlas-Internal#2307): "now" before 6 AM is read from two service days, last night's (4 AM written as 28:00) and the new
 * day's first trips (4:00). Each reading carries its own first and last trip, and "until" or "from" with the trip after or before it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryStore, ordinaryDates } from '../shared/mcpMemoryStore';

const every = (first: number, wait: number, count: number) => Array.from({ length: count }, (_, i) => ({ start: first + wait * i, minutes: 9 }));
// Sunday's night: the 300 leaves every 10 min from 2:05 to 4:35 AM, then at 5:35. Weekday's own: the 29 every 4 min from 4:32 to 4:52, then every 20 from 5:15.
const TRIPS: Record<string, Map<string, unknown>> = { Sunday: new Map([['300', [...every(1565, 10, 16), ...every(1775, 10, 1)]]]), Weekday: new Map([['29', [...every(272, 4, 6), ...every(315, 20, 40)]]]) };
vi.mock('./tripData', async importOriginal => ({
  ...(await importOriginal<typeof import('./tripData')>()),
  tripTimes: async (_ags: unknown, _from: string, _to: string, day: string) => ({ from: ['A'], to: ['B'], fromAll: ['A'], toAll: ['B'], readOn: day, routeIdsOf: new Map(), fromIds: new Set(), toIds: new Set(), routeShortNames: new Map(), noTimetable: [], noDirectTrip: false, byRoute: TRIPS[day] }),
}));

const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
afterEach(() => { delete process.env.ATLAS_MCP_NOW_AT; });

async function askedAt(utcHour: number, minute: number): Promise<Record<string, any>> {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ serviceDates: ordinaryDates('fixture', '20261212'), catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null, timezone: 'America/Toronto' } }, files: { fixture: [] } }));
  // Monday, December 14, 2026 in Toronto (UTC-5).
  process.env.ATLAS_MCP_NOW_AT = String(Date.UTC(2026, 11, 14, utcHour, minute) / 1000);
  return await (await import('./tools')).handlers.combined_frequency({ agency: 'FX', from_stop: 'A', to_stop: 'B', from_time: 'now' }) as Record<string, any>;
}

describe('combined_frequency asked "now" before 6 AM (CIV-7335)', () => {
  it('Monday 4:10 AM: Sunday\'s night bus slows after 4:35 and Weekday\'s own trips start at 4:32, each with its day', async () => {
    const r = await askedAt(9, 10);
    expect(r.now.used).toMatch(/^Sunday/);
    const night = { every: 'every 10 min until 4:35 AM', first: '4:15 AM', last: '4:35 AM', nextTrip: '5:35 AM' };
    expect(r.byWindow).toMatchObject([{ window: '4:10–5:10 AM', combined: night, eachRoute: { 300: night } }]);
    const early = { every: 'every 4 min from 4:32 AM until 4:52 AM', first: '4:32 AM', last: '4:52 AM', nextTrip: '5:15 AM' };
    expect(r.newDay).toMatchObject({ day: 'Weekday', window: '4:10–5:10 AM', combined: early, eachRoute: { 29: early } });
    // None of Weekday's own ran before 4:32, and Sunday's night buses aren't its trips.
    for (const reading of [r.newDay.combined, r.newDay.eachRoute['29']]) expect(reading).not.toHaveProperty('tripBefore');
  });
  it('Monday 6:10 AM: one day only', async () => {
    const r = await askedAt(11, 10);
    expect(r).not.toHaveProperty('newDay');
    expect(r.byWindow[0].combined).toMatchObject({ first: '6:15 AM' });
  });
});
