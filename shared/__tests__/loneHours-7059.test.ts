import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { keptRowWords, loneTripWords } from '../keptRowWords';

const plain = (t: string) => t.replace(/\u2060/g, '').replace(/[\u00a0\u202f]/g, ' ');
const bus = {} as ShapeProperties;

// SEPTA T5 to Elmwood-Island at stop 302, weekday 11 PM-2 AM: buses at 12:40, 1:12 and 1:44, two of them written as clock times (72, 104).
describe("a lone trip after midnight is in its own hour of the night, however the feed writes it (CIV-7059)", () => {
  it('SEPTA T5: the hours reach the 1:12 and 1:44 AM buses (was "from 12–1 AM")', () => {
    const lone = [72, 104, 1480];
    expect(plain(keptRowWords(bus, 'late', 'Irregular', undefined, lone, 3, lone))).toBe('3 trips from 12–2 AM');
    expect(plain(loneTripWords(lone, 'late', 'Irregular'))).toBe('3 trips from 12–2 AM');
  });
  it('one 1:12 AM bus alone gets its hour, not "Irregular"', () => {
    expect(plain(loneTripWords([72], 'late', 'Irregular'))).toBe('1 trip from 1–2 AM');
  });
  it('before midnight and before 6 AM, the words stay as they were', () => {
    expect(plain(loneTripWords([1390], 'late', 'Irregular'))).toBe('1 trip from 11 PM–12 AM');
    expect(plain(loneTripWords([130, 356], 'overnight', 'Irregular'))).toBe('2 trips from 2–3 AM and 5–6 AM');
    expect(plain(loneTripWords([1796], 'overnight', 'Irregular'))).toBe('1 trip from 5–6 AM');
  });
});
