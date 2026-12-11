// #1517 / #1518 (CIV-4903, round 5 AG11 and AG3): route_frequency names a route's letter variants (Guelph 99Lite beside
// 99) and the other agencies with a stop along it (STO beside OC Transpo's 7).
import { describe, expect, it } from 'vitest';
import { letterVariants } from './atlasData/routes';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { ALONG_ROUTE_METRES } from '../../shared/rules/limits';

const r = (shortName: string) => ({ shortName, name: shortName });

describe('letterVariants (#1517)', () => {
  it('finds the routes numbered as the asked one plus letters', () => {
    const list = [r('99'), r('99Lite'), r('99A'), r('990'), r('9'), r('199')];
    expect(letterVariants(list, r('99')).map(x => x.name)).toEqual(['99Lite', '99A']);
  });
  it('finds none for a name that does not end in a digit', () => {
    expect(letterVariants([r('Blue'), r('BlueX')], r('Blue'))).toEqual([]);
  });
});

describe('the along-route note (#1518)', () => {
  it('says the distance from the shared limit and to name the agencies for a place question', () => {
    const note = MCP_ANSWER_NOTES.otherAgenciesAlong('OC Transpo');
    expect(note).toContain(`${ALONG_ROUTE_METRES} m`);
    expect(note).toContain('name them');
  });
});
