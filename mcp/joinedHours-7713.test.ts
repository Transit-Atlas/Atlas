/** CIV-7713 with CIV-7752: the release's files read a row's hours with every id its card joins, not the one it had before (Champaign 110 Saturday: last bus 10:36 PM, really 10:56). */
import { expect, it, vi } from 'vitest';
import * as data from './atlasData';
import type { lineHours } from './lineHours';
import { agencyFiles } from './splitBuild';
import { memoryStore } from '../shared/mcpMemoryStore';

const read: Array<[string, string[]]> = [];
vi.mock('./lineHours', async original => {
  const real = await original<{ lineHours: typeof lineHours }>();
  return { ...real, lineHours: (...args: Parameters<typeof lineHours>) => { read.push([args[3], args[2].routeIds]); return real.lineHours(...args); } };
});

it('reads a row\'s hours with every joined id', async () => {
  const row = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-88.2, 40.1], [-88.1, 40.1]] }, properties: { routeId: 'EVENING', routeShortName: '110', routeLongName: 'Ruby', routeType: 3, day: 'Weekday', directionId: 0, headway: 20, headsign: 'Round Barn', headwayByPeriod: { late: 20 }, stopOrder: ['a', 'b'] } };
  const timetable = { v: 1, shards: 0, headsigns: [], routes: [['EVENING', '110'], ['LATE', '110']], trips: [[0, -1, 1, 5, 1200, 1230, null], [1, -1, 1, 5, 1260, 1290, null]], tripDirections: [0, 0], ends: [['A', 'B']], tripEnds: [0, 0] };
  data.useStore({ ...memoryStore({ catalog: [{ slug: 'mtd', name: 'MTD', region: 'Illinois' }] as never, meta: { mtd: { shortName: '', parentAgency: null, timezone: 'America/Chicago' } }, files: { mtd: [row] } as never, index: [], stopped: {} }), timetableIndex: async () => timetable as never, timetableShard: async () => ({}) });
  await agencyFiles((await data.publicAgencies())[0]);
  expect(read).toEqual([['Weekday', ['EVENING', 'LATE']]]);
});
