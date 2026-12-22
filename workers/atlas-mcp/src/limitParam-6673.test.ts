// CIV-6673 (#2456): ?limit=abc on an admin log read made NaN, which D1 refused (a 500); it now reads the default.
import { describe, expect, it } from 'vitest';
import { limitOf } from '../../../shared/mcpLinks';

describe('admin log ?limit= (CIV-6673)', () => {
  it('a non-number or empty limit reads the default', () => {
    for (const raw of ['abc', '', '  ', 'NaN', 'Infinity', null]) expect(limitOf(raw, 100, 500)).toBe(100);
  });
  it('a number is held to 1..max and read as a whole number', () => {
    expect(limitOf('25', 100, 500)).toBe(25);
    expect(limitOf('2.7', 100, 500)).toBe(2);
    expect(limitOf('0', 100, 500)).toBe(1);
    expect(limitOf('-4', 100, 500)).toBe(1);
    expect(limitOf('9999', 100, 500)).toBe(500);
  });
});
