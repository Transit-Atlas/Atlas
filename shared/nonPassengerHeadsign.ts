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
