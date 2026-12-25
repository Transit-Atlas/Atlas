/**
 * CIV-4491, CIV-4946: the words in a headsign that say the trip carries no passengers. Only these two: Strategy's sweep of
 * 157 feeds found the broader garage, deadhead and drop-off words on real passenger trips (RFTA, NJ Transit, York Region).
 * Every agency's trips with one of them are left out, by the map's processing and by Live alike.
 */
const NON_PASSENGER_HEADSIGN_WORDS = ['not in service', 'out of service'] as const;

/** A headsign that says the trip carries no passengers ("Not In Service", "Sorry...Not in Service", "Out of Service"), any case. */
export const isNonPassengerHeadsign = (headsign: string | undefined | null): boolean => {
  const key = (headsign ?? '').trim().toLowerCase();
  return NON_PASSENGER_HEADSIGN_WORDS.some(words => key.includes(words));
};

/**
 * CIV-6742 (Atlas-Internal#2016): where a trip marked "not in service" really goes, read from the signs its own stops give, or
 * null when it carries no passengers. Kingston 2's buses to the VIA station are headed "Not In Service", yet 62 of their 63
 * stops are signed "Train Station", and the city's printed timetable lists them. Pickup being allowed can't tell the two
 * apart: feeds leave it on by default, on Fairfax's garage test runs and Brampton's garage trips too. So a trip is kept only
 * when more than half of its stops name one real destination.
 */
export function destinationOnStopSigns(stopHeadsigns: readonly (string | undefined | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const sign of stopHeadsigns) {
    const name = (sign ?? '').trim();
    if (name && !isNonPassengerHeadsign(name)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  for (const [name, n] of counts) if (n * 2 > stopHeadsigns.length) return name;
  return null;
}
