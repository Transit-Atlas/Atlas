/**
 * CIV-7708: the compass way an agency's own sign gives a bus. It counts only where a sign puts a direction: first on the sign
 * ("South - 31 Greenwood", "Northbound to ...", "NB ..."), as a letter with the route number ("10 N Bristol", "45A S ...") or as NB, SB, EB
 * or WB at the end ("105 Westgate SB").
 * A compass word anywhere else is part of a place's name, and gives nothing.
 */
export type SignWord = 'Northbound' | 'Southbound' | 'Eastbound' | 'Westbound';

const WORDS: Record<string, SignWord> = { n: 'Northbound', s: 'Southbound', e: 'Eastbound', w: 'Westbound' };
export const OPPOSITE_WORD: Record<SignWord, SignWord> = { Northbound: 'Southbound', Southbound: 'Northbound', Eastbound: 'Westbound', Westbound: 'Eastbound' };

/** `endWord`: also a full word near the end ("2 MAIN NORTH", "99 Direct North GCS"), only to check a list somebody has read: a place's name can end that way. */
export function signDirection(sign: string | null | undefined, routeShortName: string, endWord = false): SignWord | null {
  const text = (sign ?? '').trim();
  const number = routeShortName.replace(/[^\w]/g, '\\$&');
  const letter = (number && new RegExp(`^${number}[A-Z]?\\s*([NSEW])\\b`).exec(text)) || /\s([NSEW])B$/.exec(text);
  if (letter) return WORDS[letter[1].toLowerCase()];
  const word = leadingDirection(text);
  if (word || !endWord) return word;
  const said = [...new Set([...text.matchAll(/\b(north|south|east|west)(?:bound)?\b|\b([NSEW])B\b/gi)].map(m => (m[1] ?? m[2])[0].toLowerCase()))];
  return said.length === 1 ? WORDS[said[0]] : null;
}

/** The direction word a sign starts with: "East - 10 ...", "Northbound to ...", "NB via ...". The stop direction tags read only this. */
export function leadingDirection(sign: string | null | undefined): SignWord | null {
  const word = /^(?:(north|south|east|west)(?:bound)?|([nsew])b)\b/i.exec((sign ?? '').trim());
  return word ? WORDS[(word[1] ?? word[2])[0].toLowerCase()] : null;
}

/** A route's two directions as its signs name them: only where every sign each way gives one word, and the two are opposites. */
export function signDirectionPair(signs: Record<0 | 1, readonly string[]>, routeShortName: string, endWord = false): Record<0 | 1, SignWord> | null {
  const [out, back] = ([0, 1] as const).map(d => {
    const words = new Set(signs[d].map(s => signDirection(s, routeShortName, endWord)));
    return words.size === 1 ? [...words][0] : null;
  });
  return out && back && OPPOSITE_WORD[out] === back ? { 0: out, 1: back } : null;
}

/** What a route row carries for its signed direction (`signDirection`, stamped by pipeline/signDirections.ts). */
export type SignedRow = { routeId?: unknown; routeShortName?: string | null; directionId?: unknown; day?: string; stopId?: unknown; signDirection?: SignWord };

/** The signed way of each of a card's two directions, where every row of both carries one word and the two are opposites; else none. */
export function signedDirections(features: readonly GeoJSON.Feature[], dirIds: readonly number[]): Map<number, SignWord> {
  const words = dirIds.map(d => {
    const rows = features.map(f => f.properties as SignedRow | null).filter(p => p?.routeId != null && p.stopId == null && Number(p.directionId ?? 0) === d);
    const said = new Set(rows.map(p => p!.signDirection));
    return said.size === 1 ? [...said][0] : undefined;
  });
  return words.length === 2 && words[0] && words[1] && OPPOSITE_WORD[words[0]] === words[1] ? new Map([[dirIds[0], words[0]], [dirIds[1], words[1]]]) : new Map();
}
