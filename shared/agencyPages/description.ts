import { agencyInSentence } from '../agencyArticle';
import { DESCRIPTION_MAX, DESCRIPTION_MIN, truncateAtWord } from '../seoText';
import { agencyLeadSentence } from './intro';
import { splitBracketedPlace } from './titles';
import type { AgencyPageSummary } from './types';

/** The fuller sentence for structured data: the intro plus what the page is. */
export function agencyDatasetDescription(a: AgencyPageSummary, intro?: string): string {
  const lead = intro ?? agencyLeadSentence(a);
  // No weekday routes: there is no route-by-route frequency to describe, so the description is the intro alone.
  return a.routes.length === 0 ? lead : `${lead} Route-by-route frequency for ${agencyInSentence(a.displayName)}, from the published schedule.`;
}

/**
 * The meta description: the intro sentence (name, route count, city, a few connections), losing the mode split, the stop
 * count and the connections in turn until it fits, and topped up with what the page is when short. 155 characters at most.
 */
export function agencyPageDescription(a: AgencyPageSummary, intro?: string, sizedBy?: string, place?: { full: string; short: string }): string {
  const shown = descriptionCuts(intro ?? agencyLeadSentence(a), place);
  // Which parts fit is decided on `sizedBy` (the intro with registry names), so shorter names never change what the
  // description keeps (#1245): it stays as before apart from the names.
  const sized = sizedBy ? descriptionCuts(sizedBy, place) : shown;
  const at = sized.findIndex(c => c.length <= DESCRIPTION_MAX);
  const picked = at >= 0 ? shown[at] : truncateAtWord(shown[shown.length - 1], DESCRIPTION_MAX);
  // The shown names can be longer than the sizing names ("Maryland Transit Administration · Bus, Metro and Light Rail"):
  // a cut that then runs past the limit gives way to the next shown cut that fits, so no description is cut off in search.
  const base = picked.length <= DESCRIPTION_MAX ? picked
    : shown.slice(Math.max(at, 0)).find(c => c.length <= DESCRIPTION_MAX) ?? truncateAtWord(picked, DESCRIPTION_MAX);
  const sizedBase = at >= 0 ? sized[at] : truncateAtWord(sized[sized.length - 1], DESCRIPTION_MAX);
  // No weekday routes: the weekday-frequency tail would contradict the intro, so the description is the intro alone.
  if (sizedBase.length >= DESCRIPTION_MIN || !sizedBase.endsWith('.') || a.routes.length === 0) return base;
  const tail = [' Weekday route frequency by time of day, from the published schedule.', ' Weekday frequency by time of day.']
    .find(t => sizedBase.length + t.length <= DESCRIPTION_MAX && base.length + t.length <= DESCRIPTION_MAX);
  return tail ? `${base}${tail}` : base;
}

/** The name the intro used before #1245, only to size the description: the registry name, its "(Place)" dropped when the sentence names that place. */
export function sizingName(name: string, place: string): string {
  const m = splitBracketedPlace(name);
  if (!m) return name;
  const paren = m[1].toLowerCase();
  const where = place.toLowerCase();
  return where.includes(paren) || paren.includes(where.replace(/^the /, '')) ? m[0] : name;
}

/**
 * The intro, then without its modes, its stops and its connections, then with its place list cut to the first place
 * ("in Greater Los Angeles and 2 other areas", #1283): the description's cuts, best wording first.
 */
function descriptionCuts(full: string, place?: { full: string; short: string }): string[] {
  const noModes = full.replace(/ \([^)]*\)(?= in )/, '');
  const noStops = noModes.replace(/ with [\d,]+ stops?/, '');
  const noConnections = noStops.replace(/ and connects with .*?\.$/, '.');
  const cuts = [full, noModes, noStops, noConnections];
  return place && place.short !== place.full ? [...cuts, noConnections.replace(` in ${place.full}`, ` in ${place.short}`)] : cuts;
}
