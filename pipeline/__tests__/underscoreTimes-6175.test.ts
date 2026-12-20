import { describe, expect, it } from 'vitest';
import { t2m } from '../transit-utils';

// CIV-6175: Roswell writes its times as 06_07; they read as times instead of none.
describe('t2m underscore times (CIV-6175)', () => {
  it('reads a time written with underscores', () => {
    expect(t2m('06_07')).toBe(367);
    expect(t2m('25_30_00')).toBe(1530);
  });
  it('reads colon times as before, an underscore inside one included', () => {
    expect(t2m('06:07:00')).toBe(367);
    expect(t2m('6:07')).toBe(367);
    expect(t2m('06:07_x')).toBeNull();
    expect(t2m('')).toBeNull();
    expect(t2m('-01_00')).toBeNull();
    expect(t2m('ab_cd')).toBeNull();
  });
});
