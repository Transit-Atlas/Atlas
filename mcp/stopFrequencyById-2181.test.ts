/**
 * #2181 (CIV-4093): stop_frequency reads every stop of one name together (each side of the street), as the map's stop
 * card does, but lists each one's stop_id so one stop can be asked about alone. A plain name query still works.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '1759', stopName: 'Broadview Ave at Langley Ave', routeIds: ['29'] } },
  { geometry: { type: 'Point', coordinates: [-79.4001, 43.7001] }, properties: { stopId: '1760', stopName: 'Broadview Ave at Langley Ave', routeIds: ['29'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return { data, a: (await data.findAgency('FX'))! };
}

describe('stop_frequency with stops that share a name (#2181)', () => {
  it('reads both stops by name and lists each one\'s stop_id', async () => {
    const { data, a } = await setup();
    const res = await data.stopFrequency(a, 'Broadview at Langley', 'Weekday');
    expect(res.matched).toBe('Broadview Ave at Langley Ave');
    expect('stopsRead' in res && res.stopsRead).toBe(2);
    expect('eachStop' in res && res.eachStop?.map(s => s.stopId)).toEqual(['1759', '1760']);
  });

  it('reads one stop alone by stop_id, and says when the ID is unknown', async () => {
    const { data, a } = await setup();
    const one = await data.stopFrequency(a, '', 'Weekday', null, '1759');
    expect(one.matched).toBe('Broadview Ave at Langley Ave');
    expect(['stopsRead' in one && one.stopsRead, 'stopId' in one && one.stopId, 'eachStop' in one]).toEqual([1, '1759', false]);
    expect('stopIdNotFound' in (await data.stopFrequency(a, '', 'Weekday', null, 'nope'))).toBe(true);
  });

  it('the tool takes stop_id without a stop name', async () => {
    await setup();
    const { handlers } = await import('./tools');
    const res = await handlers.stop_frequency({ agency: 'FX', stop_id: '1760' }) as { matched: string; stopId: string };
    expect([res.matched, res.stopId]).toEqual(['Broadview Ave at Langley Ave', '1760']);
    const none = await handlers.stop_frequency({ agency: 'FX' }) as { matched: null; note: string };
    expect(none.matched).toBeNull();
  });

  // CIV-4720: "Oakwood & Eglinton" with stop_id 5916 answered for Oakwood & St Clair without a word.
  it('says when the stop name asked names a different stop from the stop_id, and not when it matches', async () => {
    await setup();
    const { handlers } = await import('./tools');
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    const other = await handlers.stop_frequency({ agency: 'FX', stop: 'Broadview & Gerrard', stop_id: '1760' }) as { stopAsked?: string; stopNameNote?: string };
    expect(other.stopAsked).toBe('Broadview & Gerrard');
    expect(other.stopNameNote).toBe(MCP_ANSWER_NOTES.stopIdNameDiffers('1760', 'Broadview Ave at Langley Ave', 'Broadview & Gerrard'));
    const same = await handlers.stop_frequency({ agency: 'FX', stop: 'Broadview at Langley', stop_id: '1760' }) as Record<string, unknown>;
    expect(same).not.toHaveProperty('stopNameNote');
  });
});
