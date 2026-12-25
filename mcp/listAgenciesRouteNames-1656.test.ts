import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MCP_ANSWER_NOTES } from './answerNotes';

// #1656 (CIV-5383): list_agencies "Express" listed only agencies named Express, never TTC's or MiWay's Express routes.
describe('list_agencies names agencies with the query in route names too (#1656)', () => {
  // CIV-5616: the notes beside a list are list_agencies' listNotes step, in listAgenciesSteps.ts.
  const tools = readFileSync(new URL('./listAgenciesSteps.ts', import.meta.url), 'utf8');
  it('a name search with hits also reads route names, leaving out agencies already listed', () => {
    expect(tools).toMatch(/q && hits\.length && !reg && !ctry \? \(await data\.agenciesWithRouteName\(q\)\.catch\(\(\) => \[\]\)\)\.filter\(x => !hits\.some\(h => h\.name === x\.agency\)\)/);
    expect(tools).toMatch(/alsoInRouteNames: inRouteNamesCut\.rows/);
  });
  it('the note says how many and how many are shown', () => {
    expect(MCP_ANSWER_NOTES.alsoInRouteNames('Express', 12, 8)).toBe('These 12 other agencies have "Express" in route names (the first 8 shown); give them when the question is about routes or services, not agency names.');
    expect(MCP_ANSWER_NOTES.alsoInRouteNames('Express', 1, 8)).toMatch(/^One other agency has "Express" in route names;/);
  });
});
