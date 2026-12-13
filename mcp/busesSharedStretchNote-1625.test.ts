/**
 * Atlas-Internal#1625: buses_needed TTC 504 Late gave neededAt every 10 = 12 beside scheduledNow 22 while route_frequency reads every
 * 10: a group whose routes share a stretch prices targets on that shared stretch (all branches together), each branch less often.
 * The group now says so; a group without shared-stretch targets gets no such note.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { STUDIO_MINUTES } from '../shared/studioVehicles';

const every = (fn: (m: number) => number) => Object.fromEntries(STUDIO_MINUTES.map(m => [m, fn(m)]));
const shared = { routes: ['304', '504'], scheduled: 22, implied: 22, runningMin: 200, layoverMin: 20, atTarget: every(m => Math.ceil(120 / m)), atTargetEven: every(m => Math.ceil(110 / m)) };
const single = { routes: ['29'], scheduled: 15, implied: 15, runningMin: 60, layoverMin: 10, atTarget: every(m => Math.ceil(130 / m)) };

describe('buses_needed says where a shared-stretch target applies (#1625)', () => {
  it('names the shared stretch where the group has branch targets, and not otherwise', async () => {
    const file = { feed: 'f.zip', referenceDate: '20261202', periods: { late: [shared, single] } };
    data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } } as never, files: { fixture: [] }, vehicles: { fixture: file } } as never));
    const ask = (route: string) => handlers.buses_needed({ agency: 'Fixture Transit', period: 'late', route, every: 10 }) as Promise<{ groups?: Array<Record<string, unknown>> }>;
    expect((await ask('504')).groups?.[0].neededAtNote).toBe(MCP_ANSWER_NOTES.busesTargetOnSharedStretch);
    expect((await ask('29')).groups?.[0]).not.toHaveProperty('neededAtNote');
  });
});
