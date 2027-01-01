/** CIV-7296: combined_frequency's own answer carries the longest real wait, and names a gap that may be the night as that, for all routes together and for each. */
import { expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

const at = (...starts: number[]) => starts.map(start => ({ start, minutes: 9 }));
// Tahoe 50 and 51, Saturday evening: nothing from 8:52 to 9:38 PM. After midnight, the 12 stops at 2:16 AM until its 4:35.
const RUNS = new Map([
  ['50', at(1142, 1172, 1202, 1232, 1298)], ['51', at(1157, 1187, 1217, 1252, 1318)],
  ['12', at(1446, 1476, 1506, 1536, 1566, 1576, 1715, 1743, 1771)],
]);
vi.mock('./tripData', async importOriginal => ({
  ...(await importOriginal<typeof import('./tripData')>()),
  tripTimes: async () => ({ from: ['A'], to: ['B'], fromAll: ['A'], toAll: ['B'], readOn: 'Saturday', routeIdsOf: new Map(), fromIds: new Set(), toIds: new Set(), routeShortNames: new Map(), noTimetable: [], noDirectTrip: false, byRoute: RUNS }),
}));

it('gives the longest wait for all routes together, and the night break for a route on its own too', async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] }], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] } }));
  const { handlers } = await import('./tools');
  const ask = async (from_time: string, to_time: string) => ((await handlers.combined_frequency({ agency: 'FX', from_stop: 'A', to_stop: 'B', day: 'Saturday', from_time, to_time })) as Record<string, any>).byWindow[0];
  expect((await ask('19:00', '23:00')).combined).toMatchObject({ longestWaitMinutes: 46, longestWaitBetween: '8:52 PM and 9:38 PM' });
  const night = await ask('00:00', '06:00');
  for (const reading of [night.combined, night.eachRoute['12']]) {
    expect(reading.nightBreak).toMatch(/2:16 AM and 4:35 AM/);
    expect(reading.every).toMatch(/^usually every (28|30) min/);
    expect(JSON.stringify(reading)).not.toMatch(/139|longestWait/);
  }
});
