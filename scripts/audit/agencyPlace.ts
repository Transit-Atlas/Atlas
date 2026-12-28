import { configCenter, homeCheck, stopsJsonPoints, wrongPlace } from '../../pipeline/agencyIdentity.js';
import { summarizeArtifact } from '../../pipeline/releaseDiff.js';

export interface AgencyPlace {
  nearestKm: number | null;
  insideExtent: boolean;
  wrongPlace: string | null;
  /** Why the agency's live files couldn't be read: its place wasn't checked, which is not the same as having no stops (CIV-7838). */
  placeUnchecked?: string;
}

/** Where an agency's live stops are against its config's center. `get` gives null only for a file that isn't there. */
export async function agencyPlace(slug: string, center: ReturnType<typeof configCenter>, prefixes: readonly string[], get: (key: string) => Promise<string | null>): Promise<AgencyPlace> {
  try {
    let stopsJson: string | null = null;
    let prefixUsed: string | null = null;
    for (const prefix of prefixes) {
      stopsJson = await get(`${prefix}/${slug}-stops.json`);
      if (stopsJson) { prefixUsed = prefix; break; }
    }
    let home = center ? homeCheck(center, stopsJsonPoints(stopsJson)) : null;
    if (center && prefixUsed && wrongPlace(center, home)) {
      // Same points as the release gate: stops plus every route line's ends.
      const geojson = await get(`${prefixUsed}/${slug}.json`);
      const placePoints = geojson ? summarizeArtifact(geojson, stopsJson, slug).placePoints : null;
      if (placePoints?.length) home = homeCheck(center, placePoints);
    }
    return { nearestKm: home?.nearestKm ?? null, insideExtent: home?.insideExtent ?? false, wrongPlace: wrongPlace(center, home) };
  } catch (error) {
    return { nearestKm: null, insideExtent: false, wrongPlace: null, placeUnchecked: error instanceof Error ? error.message : String(error) };
  }
}
