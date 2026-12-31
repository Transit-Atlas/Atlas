/** Atlas Studio's own copy of an agency's stop file names its fields, so a new one is lost there until it is added (CIV-7591). */
import { expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths } from '../shared/mcpSplitStore';
import type { AgencyStopEdges } from '../shared/stopEdges';

const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const copyOf = async (file: AgencyStopEdges) => {
  const data = await import('./atlasData'), { agencyFiles } = await import('./splitBuild');
  data.useStore({ ...memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] } } as never), stopEdges: async () => file });
  return new Map(await agencyFiles((await data.findAgency('FX'))!)).get(splitPaths.stopEdges('fixture'));
};

it('Studio\'s copy says whether the counts leave out the buses that end, and says nothing where the file doesn\'t', async () => {
  expect(await copyOf({ version: 1, edges: {}, leaving: {}, ownLeaving: true })).toEqual({ version: 1, edges: {}, leaving: {}, ownLeaving: true });
  expect(await copyOf({ version: 1, edges: {}, leaving: {} })).toEqual({ version: 1, edges: {}, leaving: {} });
});
