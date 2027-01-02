/** The MCP's answer notes for on_demand_zones. Part of MCP_ANSWER_NOTES (answerNotes.ts), which every tool reads. */
import { longDate } from '../shared/dateText';

export const ZONE_NOTES = {
  // CIV-5353 b3 (Atlas-Internal#1837, OD7): "is that zone permanent?" gave its last day but not its hours.
  /** CIV-6746: zones past the ones an answer spells out, by name. */
  moreZones: (left: number, names: readonly string[]) => `${left} more ${left === 1 ? 'zone' : 'zones'}, without ${left === 1 ? 'its' : 'their'} hours here${names.length ? `: ${names.join('; ')}. Name them too` : ''}; ask with a place to get the hours there.`,
  zoneLastDay: (lastDay: string) => `This zone runs until its last day, ${longDate(lastDay) ?? lastDay}, and not after it. Give that date and the zone's serviceHours together whenever you say whether or how long it runs.`,
  // Atlas-Internal#1820 (CIV-5353 b3): a holiday rule in a zone's hoursNote read as Atlas's own finding; it is the zone data's own note, and Atlas models no holidays for fixed routes.
  zoneHolidayNote: `hoursNote is the zone data's own note, not Atlas's reading of the hours: give it as that note. Atlas models no holidays for fixed routes, so never carry a holiday rule from this note to a fixed route.`,
  noZoneOutline: 'This service has no zone outline: the map draws it as its pickup stops, counted in pickup.',
  cantPlace: (place: unknown, name: string | undefined) => `Atlas can't place "${place}" for ${name} here (it places a corner or station by the agency's stops), so these are all its zones.`,
  // CIV-4539 (OD1): the answer gave the zone asked about and left out the agency's other zones the tool listed.
  namedZoneFirst: (fallback: string, place: unknown) => `${fallback} The first zone listed is the one named "${place}"; the others are the agency's other on-demand zones. Give each one's name and hours too.`,
  noPlaceZones: 'No stop name matches every part of that place, so these are all the zones. Try a station or a street name as the stops are named.',
  zonesNotAtPlace: (agency: unknown, place: unknown) => `These are all of ${agency}'s zones, not zones at ${place}. Never say from this list that ${place} is served.`,
  // CIV-4737 (M4): a place answer listed one zone and the assistant guessed at the agency's other zones' weekend service.
  otherZonesNotListed: (count: number) => `These are only the zones for that place. ${count === 1 ? '1 other zone is' : `${count} other zones are`} not listed here (otherZones): their hours aren\'t in this answer, so say nothing about their service; ask without a place for them.`,
  // Atlas-Internal#1898
  onDemandMappedOnly: 'Atlas lists only the zones it has mapped, so this agency may run on-demand service beyond these: say so with the list.',
  noZoneNear: (name: string | undefined, within: number) => `No on-demand zone of ${name} covers that place or comes within ${within} m. Ask without a place for all its zones.`,
} as const;
