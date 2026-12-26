import { describe, expect, it } from 'vitest';
import { ROWS_KEPT_AS_MAIN } from '../../shared/rowsKeptAsMain';
import { CODE_EXCEPTIONS } from './codeExceptions';

describe('the card rows that keep main\'s words are on the exceptions list (CIV-6775)', () => {
  it('names the same agencies in both places', () => {
    const listed = CODE_EXCEPTIONS.filter(e => e.file === 'shared/rowsKeptAsMain.ts').map(e => e.agency);
    expect(listed.sort()).toEqual([...new Set([...ROWS_KEPT_AS_MAIN].map(k => k.split('::')[0]))].sort());
  });
});
