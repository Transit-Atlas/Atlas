import { cleanHeadsign, isMiwayExpressHeadsign } from './cleanHeadsign.js';

/** Cleaned destination equals the route title — hide on branch rows, not in stored data. */
export function isRedundantWithRouteName(
  cleaned: string,
  shortName: string | null,
  longName: string | null,
): boolean {
  const comparable = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const normalized = comparable(cleaned);
  if (longName && normalized === comparable(longName)) return true;
  if (shortName && longName) {
    const combo = `${shortName} ${longName}`;
    if (normalized === comparable(combo)) return true;
  }
  return false;
}

/**
 * Pipeline headsign for GeoJSON — never drop a GTFS headsign when cleaning strips too much.
 * Redundancy with route title is handled at display time (formatBranchLabel).
 */
export function resolveDisplayHeadsign(
  raw: string | null | undefined,
  shortName: string | null,
  longName: string | null,
): string | null {
  if (!raw?.trim()) return null;
  const trimmed = raw.trim();
  // #1836: stored and grouped with its direction code, so patterns never merge on it; the app drops the code at render.
  const cleaned = cleanHeadsign(trimmed, shortName, longName, { keepDirection: true });
  if (cleaned) return cleaned;
  if (isMiwayExpressHeadsign(trimmed)) return null;
  return trimmed;
}

/**
 * The branch a replacement bus runs under, from its raw timetable headsign ("506B Carlton Replacement Bus towards
 * Spadina" on route 506): cleaning that headsign keeps only "Spadina", so the branch and the replacement fact are read
 * from the raw words here, in the one place that cleans headsigns for display. The branch is the word before "Replacement
 * Bus" that is the route's own number carrying a letter ("506B"), wherever it stands: the TTC's own headsigns put the
 * direction first ("East - 506B Carlton Replacement Bus towards …"). With no such word the fact is '' (a replacement
 * bus with no named branch). Null when the headsign never says replacement bus. Never read from a vehicle or route id.
 */
export function replacementBusBranch(headsign: string | null | undefined, shortName: string | null | undefined): string | null {
  const before = headsign?.match(/^(.*?)replacement bus/i)?.[1];
  if (before == null) return null;
  const short = shortName?.trim() ?? '';
  const unpadded = (/^\d+$/.test(short) ? short.replace(/^0+(?=\d)/, '') : short).toLowerCase();
  if (!unpadded) return '';
  return before.match(/[\p{L}\p{N}]+/gu)?.find(w => w.toLowerCase().startsWith(unpadded) && /^\p{L}+$/u.test(w.slice(unpadded.length))) ?? '';
}

/** How a replacement bus is named on the hover box and the vehicle card title, in the same words ("506B replacement bus"). */
export function replacementBusText(branch: string | null | undefined): string | null {
  if (branch == null) return null;
  return branch ? `${branch} replacement bus` : 'replacement bus';
}

/**
 * The one name for a direction that has nothing better (CIV-1569): its bound label ("Westbound") when it has one, else
 * "Direction " + its number counted from 1, so GTFS direction 0 reads "Direction 1" and direction 1 "Direction 2".
 * Route card rows, the report's details and Live's direction names all use it; never write "Direction ${id}" by hand.
 */
export function directionBranchFallback(
  directionId: number,
  boundLabel?: string,
): string {
  return boundLabel ?? `Direction ${directionId + 1}`;
}
