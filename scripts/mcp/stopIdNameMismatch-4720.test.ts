/**
 * CIV-4720: stop_frequency with stop "Oakwood & Eglinton" and stop_id 5916 answered for Oakwood & St Clair without a
 * word. Every tool that takes both a stop name and a stop_id says when the name names a different stop; a new tool
 * taking stop_id fails here until it is listed with a call that shows the note.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../../shared/mcpMemoryStore';
import { stopNameNamesOther } from '../../shared/stopNameText';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> };
const lineFeatures = FIXTURE.features.map(f => ({ ...f, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } }));
const stopFeatures = [
  { geometry: { type: 'Point', coordinates: [-79.4, 43.7] }, properties: { stopId: '1760', stopName: 'Broadview Ave at Langley Ave', routeIds: ['29'] } },
];
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const MATCHED = 'Broadview Ave at Langley Ave';

async function setup() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: JSON.parse(JSON.stringify([...lineFeatures, ...stopFeatures])) } }));
  return (await import('./tools')).handlers;
}

// One call per tool that takes stop_id; the route arguments are whatever reaches an answer for the stop.
const CALLS: Record<string, (stop: string) => Record<string, unknown>> = {
  stop_frequency: stop => ({ agency: 'FX', stop, stop_id: '1760' }),
  transfer_waits: stop => ({ agency: 'FX', from_route: '29', to_route: '29', stop, stop_id: '1760' }),
};

describe('a stop name that disagrees with stop_id is said (CIV-4720)', () => {
  it('lists every tool that takes stop_id', async () => {
    const { TOOLS } = await import('./toolDefs');
    const withStopId = TOOLS.filter(t => 'stop_id' in (t.inputSchema.properties as Record<string, unknown>)).map(t => t.name).sort();
    expect(withStopId).toEqual(Object.keys(CALLS).sort());
  });

  for (const [tool, call] of Object.entries(CALLS)) {
    it(`${tool}: names the stop it answered for when the name asked is another stop, and says nothing when it matches`, async () => {
      const handlers = await setup();
      const { MCP_ANSWER_NOTES } = await import('./answerNotes');
      const other = await handlers[tool](call('Broadview & Gerrard')) as Record<string, unknown>;
      expect(other.stopAsked).toBe('Broadview & Gerrard');
      expect(other.stopNameNote).toBe(MCP_ANSWER_NOTES.stopIdNameDiffers('1760', MATCHED, 'Broadview & Gerrard'));
      const same = await handlers[tool](call('Broadview at Langley')) as Record<string, unknown>;
      expect(same).not.toHaveProperty('stopNameNote');
      const idOnly = await handlers[tool](call('')) as Record<string, unknown>;
      expect(idOnly).not.toHaveProperty('stopNameNote');
    });
  }

  it('reads the ticket\'s case as another stop', () => {
    expect(stopNameNamesOther('Oakwood & Eglinton', 'Oakwood Ave at St Clair Ave West')).toBe(true);
    expect(stopNameNamesOther('Oakwood & St Clair', 'Oakwood Ave at St Clair Ave West')).toBe(false);
    expect(stopNameNamesOther('', 'Oakwood Ave at St Clair Ave West')).toBe(false);
  });
});
