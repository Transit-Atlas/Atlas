/** CIV-6159: what moved between two readings of the same release (map-unmoved.ts). */

/** One map line in one part of the day. `passes`: the filter steps it passes. */
export interface LineReading { route: string; day: string; direction: unknown; to: unknown; period: string; passes: string; colour: number | null; faded: boolean }
/** One route card in one part of the day. `leftOut`: the directions that run and aren't shown, with their trips. */
export interface CardReading { route: string; period: string; lines: string; saysNoTrips: number; leftOut: string[] }
export interface Move { what: 'filter' | 'colour' | 'faded' | 'card'; where: string; before: string; after: string }
type Reading = { lines: LineReading[]; cards: CardReading[] };

/** Every line and card that reads differently. Both readings come from one file, so their lines are in the same order. */
export function compareReadings(before: Reading, after: Reading): Move[] {
  if (before.lines.length !== after.lines.length || before.cards.length !== after.cards.length) throw new Error('The two readings hold different lines');
  const moves: Move[] = [];
  before.lines.forEach((a, i) => {
    const b = after.lines[i];
    const where = `${a.route} ${a.day} ${a.period} direction ${a.direction} to ${a.to}`;
    if (a.passes !== b.passes) moves.push({ what: 'filter', where, before: a.passes || 'none', after: b.passes || 'none' });
    if (a.colour !== b.colour) moves.push({ what: 'colour', where, before: String(a.colour), after: String(b.colour) });
    if (a.faded !== b.faded) moves.push({ what: 'faded', where, before: String(a.faded), after: String(b.faded) });
  });
  before.cards.forEach((a, i) => {
    const b = after.cards[i];
    if (a.lines !== b.lines) moves.push({ what: 'card', where: `${a.route} ${a.period}`, before: a.lines || 'nothing', after: b.lines || 'nothing' });
  });
  return moves;
}
