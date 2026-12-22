/**
 * CIV-6221: stop_frequency adds the stop card's explanation only when a clock time it gives is one Atlas worked out.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { AgencyStopEdges } from '../shared/stopEdges';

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
  // The rows here give no clock time (their words are a plain "every N min"), so there is nothing to explain at any stop; the cases
  // that give a time, and the exact per-row flags, are in estimatedTimesExact-6221.test.ts.
  it('adds nothing where the answer gives no clock time, even at a stop where every time is estimated', async () => {
    const handlers = await setup({ '1759': [8, 8], '1760': [4, 4] });
    expect(await ask(handlers, { stop: 'Broadview at Langley' })).not.toHaveProperty('estimatedTimesNote');
    expect(await ask(handlers, { stop_id: '1759' })).not.toHaveProperty('estimatedTimesNote');
  });
  it('adds nothing for a stop with no estimates, or only some', async () => {
    expect(await ask(await setup(), { stop: 'Broadview at Langley' })).not.toHaveProperty('estimatedTimesNote');
    expect(await ask(await setup({ '1759': [3, 8], '1760': [4, 4] }), { stop_id: '1759' })).not.toHaveProperty('estimatedTimesNote');
  });
});
