/**
 * CIV-5279: names people use for a line that the agency's own schedule never gives, so no matcher can find them. Only for a name
 * that can't be found any other way: OC Transpo's file calls these "1" and "2", with each end's name ("Blair ↔ Tunney's Pasture").
 */
import { nameWords } from './agencyNameMatch';

const ROUTE_NICKNAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  octranspo: { 'Confederation Line': '1', 'Trillium Line': '2' },
};

/** Words that may stand around a nickname ("the O-Train Confederation Line"). */
const AROUND = new Set(['the', 'line', 'o', 'train']);
const telling = (text: string) => nameWords(text).filter(w => !AROUND.has(w)).join(' ');

/** The route number a line's nickname means at an agency, or null. */
export function routeByNickname(slug: string, typed: string): string | null {
  const asked = telling(typed);
  return asked ? Object.entries(ROUTE_NICKNAMES[slug] ?? {}).find(([name]) => telling(name) === asked)?.[1] ?? null : null;
}
