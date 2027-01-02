/**
 * CIV-7373: routes_by_hours ends_after names a route whose last trip left its first stop before the time but is still running
 * then (STM 86: left 1:47 AM, at stops until 2:44), and counts a trip leaving at the time asked (TransLink 319 at 2:00).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { lastArrivalOf, splitTimetable, type Timetable, type TimetableIndex } from '../shared/timetable';
import { MCP_ANSWER_NOTES } from './answerNotes';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const features = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function listed(asked: string, lastStart: string, arrives: number | null) {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } }));
  const a = (await data.findAgency('FX'))!;
  const spanOf = async (r: { span: { first: string | null; last: string | null; breaks: string[] } | null }) => (r.span ? { ...r.span, last: lastStart } : null);
  const rows = await data.routesByHours(a, 'Weekday', null, null, spanOf, data.serviceNightClock(data.parseClock(asked)), async () => arrives);
  return rows.find(r => r.route === '29');
}

describe('routes_by_hours ends_after (CIV-7373)', () => {
  it('names a route whose last trip left before the time and is still running, with when it reaches its last stop', async () => {
    const row = await listed('02:00', '1:47 AM (after midnight)', 24 * 60 + 164);
    expect(row?.stillRunningUntil).toBe('2:44 AM (after midnight)');
  });
  it('counts a trip leaving at exactly the time asked', async () => {
    const row = await listed('02:00', '2:00 AM (after midnight)', 26 * 60 + 30);
    expect(row).toBeDefined();
    expect(row?.stillRunningUntil).toBeUndefined();
  });
  it('leaves out a route whose last trip finished by the time', async () => {
    expect(await listed('02:00', '1:10 AM (after midnight)', 25 * 60 + 50)).toBeUndefined();
    expect(await listed('02:00', '1:10 AM (after midnight)', 26 * 60)).toBeUndefined();
  });
  it('reads an evening cut-off the same way', async () => {
    expect((await listed('11 PM', '10:50 PM', 23 * 60 + 30))?.stillRunningUntil).toBe('11:30 PM');
  });
  it('reads the latest arrival of every trip that day, whichever left last', () => {
    const t = { routes: [['29', '29']], trips: [[0, -1, 1, 5, 1547, 1604, null], [0, -1, 1, 5, 1500, 1530, null], [0, -1, 2, 5, 1600, 1700, null]] } as unknown as Pick<TimetableIndex, 'routes' | 'trips'>;
    expect(lastArrivalOf(t, ['29'], 'Weekday', 1560)).toBe(1604);
    expect(lastArrivalOf(t, ['29'], 'Sunday', 1560)).toBeNull();
    // A short trip leaves last (1:40 AM, done at 1:52) while a longer one that left at 1:20 is out until 2:25: the latest arrival counts.
    const longer = { routes: [['29', '29']], trips: [[0, -1, 1, 30, 1520, 1585, null], [0, -1, 1, 8, 1540, 1552, null]] } as unknown as Pick<TimetableIndex, 'routes' | 'trips'>;
    expect(lastArrivalOf(longer, ['29'], 'Weekday', 1560)).toBe(1585);
    // One leaving at 2:10 AM, after the time asked, isn't still running at 2:00.
    const later = { routes: [['29', '29']], trips: [[0, -1, 1, 30, 1500, 1540, null], [0, -1, 1, 30, 1570, 1640, null]] } as unknown as Pick<TimetableIndex, 'routes' | 'trips'>;
    expect(lastArrivalOf(later, ['29'], 'Weekday', 1560)).toBe(1540);
  });
  it('routes_by_hours gives it apart with the time that trip ends, and says when Atlas has no arrival times', async () => {
    const data = await import('./atlasData'), { handlers } = await import('./tools');
    const base = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: features as never } });
    const id = String(FIXTURE.features[0].properties.routeId), trips = [[600, 660], [1520, 1645], [1540, 1552]];
    const { index } = splitTimetable({
      v: 1, referenceDate: '20261202', days: { Weekday: '20261202', Saturday: null, Sunday: null }, places: ['A', 'B'], routes: [[id, '29']], headsigns: ['Beta'],
      trips: trips.map(([start, end]) => [0, 0, 1, [0, start, start, 1, end, end]]),
    } as Timetable);
    const ask = async (withTimes: boolean, store = base) => {
      data.useStore({ ...store, timetableIndex: async () => (withTimes ? index : null) });
      return await handlers.routes_by_hours({ agency: 'FX', ends_after: '3 AM' }) as { stillRunningRoutes?: Array<{ route: string; stillRunningUntil: string }>; stillRunningNote?: string; occasionalRoutes?: Array<{ route: string; stillRunningUntil?: string }>; occasionalNote?: string };
    };
    const out = await ask(true);
    expect(out.stillRunningRoutes).toMatchObject([{ route: '29', stillRunningUntil: '3:25 AM (after midnight)' }]);
    expect(out.stillRunningNote).toBe(MCP_ANSWER_NOTES.stillRunningByHours(1));
    expect((await ask(false)).stillRunningNote).toBe(MCP_ANSWER_NOTES.stillRunningUnchecked);
    const school = features.map(f => ({ ...f, properties: { ...f.properties, serviceClass: 'irregular' } }));
    const rare = await ask(true, memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: school as never } }));
    expect(rare.stillRunningRoutes).toBeUndefined();
    expect(rare.occasionalRoutes).toMatchObject([{ route: '29', stillRunningUntil: '3:25 AM (after midnight)' }]);
    expect(rare.occasionalNote).toBe(MCP_ANSWER_NOTES.occasionalStillRunning);
  });
});
