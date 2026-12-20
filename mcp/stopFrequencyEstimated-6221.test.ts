/**
 * CIV-6221: stop_frequency adds the stop card's explanation as a note when every time at the stop was worked out by Atlas
 * (stopTimesEstimated, the stop card's rule); a stop with no estimates, or only some, answers as before.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { AgencyStopEdges } from '../shared/stopEdges';
import { ESTIMATED_TIME_HINT } from '../shared/noticeCopy';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '1759', stopName: 'Broadview Ave at Langley Ave', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.4001, 43.7001] }, properties: { stopId: '1760', stopName: 'Broadview Ave at Langley Ave', routeIds: ['29'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function setup(estimated?: AgencyStopEdges['estimated']) {
  const data = await import('./atlasData');
  const base = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } });
  data.useStore({ ...base, async stopEdges() { return { version: 1, edges: {}, ...(estimated ? { estimated } : {}) }; } });
  return (await import('./tools')).handlers;
}
const ask = async (handlers: Awaited<ReturnType<typeof setup>>, args: Record<string, unknown>) => await handlers.stop_frequency({ agency: 'FX', ...args }) as Record<string, unknown>;

describe('stop_frequency on a stop whose times Atlas worked out (CIV-6221)', () => {
  it('adds the explanation as a note when every time at the stop is estimated', async () => {
    const handlers = await setup({ '1759': [8, 8], '1760': [4, 4] });
    expect((await ask(handlers, { stop: 'Broadview at Langley' })).estimatedTimesNote).toBe(ESTIMATED_TIME_HINT);
    expect((await ask(handlers, { stop_id: '1759' })).estimatedTimesNote).toBe(ESTIMATED_TIME_HINT);
  });
  it('adds nothing for a stop with no estimates, only some, or when one of its stops is not all estimated', async () => {
    expect(await ask(await setup(), { stop: 'Broadview at Langley' })).not.toHaveProperty('estimatedTimesNote');
    const some = await setup({ '1759': [3, 8], '1760': [4, 4] });
    expect(await ask(some, { stop_id: '1759' })).not.toHaveProperty('estimatedTimesNote');
    expect(await ask(some, { stop: 'Broadview at Langley' })).not.toHaveProperty('estimatedTimesNote');
    expect((await ask(some, { stop_id: '1760' })).estimatedTimesNote).toBe(ESTIMATED_TIME_HINT);
  });
});
