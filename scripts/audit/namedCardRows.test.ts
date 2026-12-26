import { describe, expect, it } from 'vitest';
import { ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import { UNEVEN_LINE_CARDS } from '../../shared/lastStopLines';
import { CODE_EXCEPTIONS } from './codeExceptions';
import { namesMatchingNothing } from './namedCardRows';

const names = [...ROWS_KEPT_AS_MAIN, ...UNEVEN_LINE_CARDS];
const row = { routeId: '181', directionId: 1, headsign: 'SHORT HILLS HILTON HOTEL VIA VAUXHALL', day: 'Sunday' };
const line = { routeId: '239', directionId: 0, headsign: 'HOBOKEN', day: 'Weekday' };

describe('a card named by hand that matches nothing is listed (CIV-6775)', () => {
  it('is quiet while the row and the line are in the file', () => {
    expect(namesMatchingNothing(names, 'njt', [row, line])).toEqual([]);
  });
  it.each([
    ['a new destination', { ...row, headsign: 'SHORT HILLS' }], ['a new route ID', { ...row, routeId: '182' }], ['another direction', { ...row, directionId: 0 }],
    ['another day', { ...row, day: 'Saturday' }], ['only a stop', { ...row, stopId: '9' }],
  ])('names the row after %s', (_, changed) => {
    expect(namesMatchingNothing(names, 'njt', [changed, line])).toEqual(['njt::181::1|SHORT HILLS HILTON HOTEL VIA VAUXHALL|Sunday|midday']);
  });
  it('the lines left off by name are on the exceptions list, for the same agencies', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/lastStopLines.ts' && e.link === 'CIV-6775').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...UNEVEN_LINE_CARDS].map(k => k.split('::')[0]))].sort());
  });
});
