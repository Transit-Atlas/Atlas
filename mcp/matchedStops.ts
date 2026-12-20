/**
 * CIV-6396: the stops a place matched, as routes_near and on_demand_zones list them. Kept apart from atlasData/ so the
 * tools that mock the data layer still read it, and from toolHelpers.ts so the data layer can use it with no cycle.
 */
import { MCP_ANSWER_NOTES } from './answerNotes.js';
import { cutList } from './listCut.js';

/** CIV-6396: the stops a place matched, cut to eight, saying how many more there are (they are read too). */
export const matchedStopsOf = (seeds: ReadonlyArray<{ name: string }>) => { const cut = cutList([...new Set(seeds.map(s => s.name))], 8); return { matchedStops: cut.rows, ...(cut.truncated ? { matchedStopsMore: MCP_ANSWER_NOTES.matchedStopsMore(cut.leftOut) } : {}) }; };
