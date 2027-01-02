import { describe, expect, it } from 'vitest';
import { FEW_BUSES_KEPT_AS_MAIN } from '../../shared/fewBusesKeptAsMain';
import { TRIPS_KEPT_AS_WAIT } from '../../shared/tripsKeptAsWait';
import { LISTS_KEPT_AS_MAIN } from '../../shared/listsKeptAsMain';
import { ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import { STOP_ROWS_KEPT_AS_MAIN } from '../../shared/stopCardsKeptAsMain';
import { CODE_EXCEPTIONS } from './codeExceptions';

describe('the card rows that keep main\'s words are on the exceptions list (CIV-6775)', () => {
  it('names the same agencies in both places', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/rowsKeptAsMain.ts').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...ROWS_KEPT_AS_MAIN].map(k => k.split('::')[0]))].sort());
  });
});

describe('the route list lines that keep main\'s words are on the exceptions list (CIV-6520)', () => {
  it('names the same agencies in both places', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/listsKeptAsMain.ts').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...LISTS_KEPT_AS_MAIN.keys()].map(k => k.split('::')[0]))].sort());
  });
});

describe('the stop card destinations that keep main\'s words are on the exceptions list (CIV-7626, CIV-7567)', () => {
  it('names the same agencies in both places', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/stopCardsKeptAsMain.ts').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...STOP_ROWS_KEPT_AS_MAIN].map(k => k.split('::')[0]))].sort());
  });
});

describe('the stop card lines that keep main\'s wait are on the exceptions list (CIV-7593)', () => {
  it('names the same agencies in both places', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/fewBusesKeptAsMain.ts').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...FEW_BUSES_KEPT_AS_MAIN].map(k => k.split('::')[0]))].sort());
  });
});

describe('the stop card lines that keep their wait instead of too few trips are on the exceptions list (CIV-6924)', () => {
  it('names the same agencies in both places', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/tripsKeptAsWait.ts').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...TRIPS_KEPT_AS_WAIT].map(k => k.split('::')[0]))].sort());
  });
});
