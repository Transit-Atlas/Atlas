import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { closestNamesIn } from './atlasData/closestNames';
import { MCP_ANSWER_NOTES as N } from './answerNotes';

// Transit-Atlas/Atlas-Internal#1671 (CIV-5360): a name that finds no agency, route or stop lists the closest names to try,
// from the one shared matcher, in the same words everywhere, so the next call can succeed.
describe('not-found answers list the closest names (#1671)', () => {
  it('finds stop names that share a telling word, best first, and none that share nothing', () => {
    const stops = ['Dufferin St at King St West', 'Dufferin Station', 'Broadview Station', 'Queen St West at Bathurst St'];
    expect(closestNamesIn(stops, 'Dufferin Stn')[0]).toBe('Dufferin Station');
    expect(closestNamesIn(stops, 'Dufferin')).toEqual(expect.arrayContaining(['Dufferin Station', 'Dufferin St at King St West']));
    expect(closestNamesIn(stops, 'Zzyzx Road')).toEqual([]);
  });

  it('words the closest names one way, and adds nothing when there are none', () => {
    expect(N.closestNames(['A', 'B'])).toBe(' Closest: A; B. Call again with one of them if it\'s the one meant.');
    expect(N.closestNames([])).toBe('');
  });

  it('every not-found path uses the shared wording (guard)', () => {
    const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(read('./atlasData/catalog.ts')).toContain('MCP_ANSWER_NOTES.closestNames(near.map(x => x.name))');
    expect(read('./atlasData/closestNames.ts')).toContain('MCP_ANSWER_NOTES.closestNames(near)} Otherwise, a');
    expect(read('./tripData.ts')).toContain('MCP_ANSWER_NOTES.closestNames(closestNamesIn(');
    expect(read('./liveNowTools.ts').match(/closestNames\(await data\.closestRouteNames/g)?.length).toBe(2);
    expect(read('./liveNowTools.ts')).toContain('await data.noStopAnswer(a,');
    expect(read('./tools.ts')).toContain('await data.noStopAnswer(a,');
    expect(read('./tools.ts')).toContain(': await data.noAgencyMatching(missing.q)');
    expect(read('./transferTools.ts')).toContain('N.noStopMatchClosest');
  });
});
