/** CIV-7593: Atlas Studio's own copy of an agency's stop file names its fields. Without this one, Studio kept waits the site's card drops. */
import { expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths } from '../shared/mcpSplitStore';
import type { AgencyStopEdges } from '../shared/stopEdges';

const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

it("Studio's copy keeps the buses of a row where only 1 or 2 leave", async () => {
  const file = {
    version: 1, edges: { S1: { '7|0|Weekday|Downtown||': {} } },
    fewBuses: { trip: ['t1', 't2'], rows: { '7|0|Weekday|Downtown||': { destination: 'Downtown', buses: { midday: { '0-1': [['S1'], [600, 660]] } } } } },
  } as unknown as AgencyStopEdges;
  const data = await import('./atlasData'), { agencyFiles } = await import('./splitBuild');
  data.useStore({ ...memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] } } as never), stopEdges: async () => file });
  expect(new Map(await agencyFiles((await data.findAgency('FX'))!)).get(splitPaths.stopEdges('fixture'))).toEqual(file);
});
