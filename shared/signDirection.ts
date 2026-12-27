/**
 * CIV-7708: the compass way an agency's own sign gives a bus. It counts only where a sign puts a direction: first on the sign
 * ("South - 31 Greenwood", "Northbound to ...", "NB ...") or as a letter with the route number ("10 N Bristol", "45A S ...").
 * A compass word anywhere else is part of a place's name, and gives nothing.
 */
export type SignWord = 'Northbound' | 'Southbound' | 'Eastbound' | 'Westbound';

const WORDS: Record<string, SignWord> = { n: 'Northbound', s: 'Southbound', e: 'Eastbound', w: 'Westbound' };
export const OPPOSITE_WORD: Record<SignWord, SignWord> = { Northbound: 'Southbound', Southbound: 'Northbound', Eastbound: 'Westbound', Westbound: 'Eastbound' };

export function signDirection(sign: string | null | undefined, routeShortName: string): SignWord | null {
  const text = (sign ?? '').trim();
  const number = routeShortName.replace(/[^\w]/g, '\\$&');
  const letter = number && new RegExp(`^${number}[A-Z]?\\s*([NSEW])\\b`).exec(text);
  if (letter) return WORDS[letter[1].toLowerCase()];
  const word = /^(?:(north|south|east|west)(?:bound)?|([nsew])b)\b/i.exec(text);
  return word ? WORDS[(word[1] ?? word[2])[0].toLowerCase()] : null;
}

/** A route's two directions as its signs name them: only where every sign each way gives one word, and the two are opposites. */
export function signDirectionPair(signs: Record<0 | 1, readonly string[]>, routeShortName: string): Record<0 | 1, SignWord> | null {
  const [out, back] = ([0, 1] as const).map(d => {
    const words = new Set(signs[d].map(s => signDirection(s, routeShortName)));
    return words.size === 1 ? [...words][0] : null;
  });
  return out && back && OPPOSITE_WORD[out] === back ? { 0: out, 1: back } : null;
}
