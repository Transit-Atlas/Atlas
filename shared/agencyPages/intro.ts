import { agencyInSentence, agencySentenceStart } from '../agencyArticle';
import { countText } from '../numberText';
import { agencyTodayYmd } from '../feedAvailability';
import { agencyStoppedText } from '../noticeCopy/emptyStates';
import { plural } from '../overflowText';
import { CONNECTS_WITH, PART_OF, namesList } from './places';
import { agencyTitle } from './titles';
import type { AgencyPageSummary } from './types';

/**
 * One plain sentence, the same template for every agency (the mode split appears when there is more than one mode):
 * "Hamilton Street Railway operates 31 routes in Hamilton with 1,980 stops and connects with GO Transit and Burlington Transit."
 * Stops are unique places (same-name stops within 150 m count once); the connects-with clause drops when there are none.
 */
export function agencyIntroSentence(
  a: Pick<AgencyPageSummary, 'name' | 'city' | 'routes' | 'stops' | 'resumesOn' | 'timezone' | 'commonName'>,
  place: string,
  connections: ReadonlyArray<{ name: string }> = [],
  modes: ReadonlyArray<{ label: string; routes: number }> = [],
  title: string = agencyTitle(a),
  /** CIV-1277: the member's parent agency, named after it ("MTA NYCT Subway, part of MTA New York, operates …"). */
  parentName?: string,
  todayYmd: string = agencyTodayYmd(a),
): string {
  const n = a.routes.length;
  // CIV-6177: an agency with no service at all until a later day says so, by its common name (a town hasn't stopped, its bus has); once that day comes, the plain words are back.
  if (n === 0 && a.resumesOn && a.resumesOn > todayYmd) return agencyStoppedText(agencySentenceStart(a.commonName ?? title), a.resumesOn);
  if (n === 0) return `${agencySentenceStart(title)} has no weekday routes in the data.`;
  let s = `${introLead(a, place, modes, title, parentName)}${place}`;
  if (a.stops) s += ` with ${countText(a.stops)} ${plural(a.stops, 'stop')}`;
  if (connections.length) s += `${CONNECTS_WITH}${namesList(connections.map(c => agencyInSentence(c.name)))}`;
  return `${s}.`;
}

/** Everything in the intro before the place: "Hamilton Street Railway operates 31 routes in ". */
export function introLead(
  a: Pick<AgencyPageSummary, 'name' | 'routes'>,
  place: string,
  modes: ReadonlyArray<{ label: string; routes: number }> = [],
  title: string = agencyTitle(a),
  parentName?: string,
): string {
  const n = a.routes.length;
  // Ryan (2026-11-02): "{Member name}, part of {Parent name}, operates N routes in …".
  return `${agencySentenceStart(title)}${parentName ? `${PART_OF}${parentName},` : ''} operates ${countText(n)} ${plural(n, 'route')}${modes.length > 1 ? ` (${modesText(modes, ', ')})` : ''} in `;
}

/** "3 subway · 2 light rail · 209 bus" */
export function modesText(byMode: ReadonlyArray<{ label: string; routes: number }>, separator = ' · '): string {
  return byMode.map(m => `${countText(m.routes)} ${m.label.toLowerCase()}`).join(separator);
}

/** One sentence that stands alone: "210 weekday routes." */
export function agencyLeadSentence(a: Pick<AgencyPageSummary, 'routes'>): string {
  const n = a.routes.length;
  return `${n} weekday ${plural(n, 'route')}.`;
}
