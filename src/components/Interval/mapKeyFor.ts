/**
 * What a map's route lines are coloured by, for the colours the key explains: the timetable's frequency, or the gaps between
 * vehicles now. Null: neither (a Studio view coloured by lateness, Fleet's one grey).
 */
export type LineColours = 'frequency' | 'frequencyNow' | null;

/**
 * CIV-6300: which colour key the map shows, decided here for every page with a map. It goes by what the lines are coloured by,
 * never by which page it is: the main map left the key out on Studio's pages, so Studio's Live never had Live's. A page drawn
 * on the map says what its lines are coloured by (PageMapOverlay.lineColours, which it can't leave out).
 */
export function mapKeyFor({ shown, ownKey, live, page }: {
  /** Settings, "Show map legend". */
  shown: boolean;
  /** Night and Frequent Service draw lines in their own colours, with their own key (ResearchLegend). */
  ownKey: boolean;
  /** Live is on over the main map. */
  live: boolean;
  /** The page drawn on the map and its lines' colours; null on the main map itself. */
  page: { lineColours: LineColours } | null;
}): LineColours {
  if (!shown || ownKey) return null;
  if (page) return page.lineColours;
  return live ? 'frequencyNow' : 'frequency';
}
