import { describe, expect, it } from 'vitest';
import { compareReadings, type CardReading, type LineReading } from './mapUnmoved';

/** CIV-6159: the check that a card's new words leave the map alone names each thing that moved. */
const line: LineReading = { route: '10', day: 'Saturday', direction: 1, to: 'Limited Brands', period: 'evening', passes: '60', colour: 39, faded: false };
const card: CardReading = { route: 'Saturday|10', period: 'evening', lines: 'to Limited Brands: Irregular', saysNoTrips: 0, leftOut: [] };

describe('compareReadings', () => {
  it('finds nothing where only the card changed its words, apart from the card', () => {
    const moves = compareReadings({ lines: [line], cards: [card] }, { lines: [{ ...line }], cards: [{ ...card, lines: 'to Limited Brands: every 20 min until 9:01 PM' }] });
    expect(moves.map(m => m.what)).toEqual(['card']);
  });

  it('names a filter, colour and faded-line move (COTA 10: 39 to 20, and into the 20 and 30 filters)', () => {
    const moves = compareReadings({ lines: [line], cards: [] }, { lines: [{ ...line, passes: '20,30,60', colour: 20, faded: true }], cards: [] });
    expect(moves.map(m => [m.what, m.before, m.after])).toEqual([['filter', '60', '20,30,60'], ['colour', '39', '20'], ['faded', 'false', 'true']]);
  });

  it('refuses two readings of different lines', () => {
    expect(() => compareReadings({ lines: [line], cards: [] }, { lines: [], cards: [] })).toThrow();
  });
});
